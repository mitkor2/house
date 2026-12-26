import type { AnswerValue, InspectionContext, Room } from '@/domain/checklist/types'
import { ACCEPTS_SETUP, MAX_SYNC_OPS, type Bootstrap, type SyncOp, type SyncOpBody, type SyncResponse, type SyncResult } from '@/domain/sync'
import { isQuota, Local, type Failure, type OpRow, type PhotoRow, type WriteTx } from './database'
import { answerKey, applyToBase, foldAnswers, sameValue, toConflict, type Base } from './fold'
import { resizePhoto } from './resize'
import type { Annotation, InspectionState, LocalPhoto, SaveState } from './types'

export type Deps = {
  fetch: typeof fetch
  resize: (file: File) => Promise<ArrayBuffer>
  /** Runs one synchroniser at a time across all tabs of this person. */
  lock: (name: string, fn: () => Promise<void>) => Promise<void>
}
export type Snapshot = { state: InspectionState | null; error: string | null }

const EMPTY: Snapshot = { state: null, error: null }
const NO_SPACE = 'Няма място на устройството. Последната промяна не е записана. Освободете място и опитайте отново.'
const NOT_SAVED = 'Устройството не записа последната промяна. Опитайте отново.'
const SIGNED_OUT = 'Влезте отново в профила си, за да се изпратят данните. Те са запазени на устройството.'
const UNAVAILABLE = 'Огледът вече не е достъпен за Вас. Неизпратените данни са запазени на устройството.'
const FIRST_OPEN = 'Този оглед още не е отварян на това устройство. Свържете се с интернет, за да го заредите.'
const BATCH_BYTES = 800_000
const TICK_MS = 20_000
const MAX_BACKOFF_MS = 60_000

/** No answer from our server: weak signal, captive portal, restart. Everything stays queued. */
class Offline extends Error {}
/** The server answered that this session may not go on. */
class Stopped extends Error {}

let tail: Promise<void> = Promise.resolve()
const webLock: Deps['lock'] = async (name, fn) => {
  if (globalThis.navigator?.locks) return void (await navigator.locks.request(name, fn))
  const run = tail.then(fn, fn)
  tail = run.catch(() => {})
  return run
}
export const browserDeps = (): Deps => ({ fetch: globalThis.fetch.bind(globalThis), resize: resizePhoto, lock: webLock })

const uuid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

/** Local-first store of one signed-in person. Every change is on disk before its promise resolves. */
export class Engine {
  private local: Local
  private snapshots = new Map<string, Snapshot>()
  private listeners = new Map<string, Set<() => void>>()
  private reloads = new Map<string, Promise<void>>()
  private urls = new Map<string, string>()
  /** Problems of the moment; not stored, a successful attempt clears them. */
  private blocked = new Map<string, string>()
  private storageError: string | null = null
  private signedOut = false
  private channel: BroadcastChannel | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private backoff = 0
  private running: Promise<void> | null = null
  private again = false
  private wantsPull = new Set<string>()
  private stops: (() => void)[] = []
  private deviceId: Promise<string> | null = null
  private closed = false

  constructor(readonly userId: string, private deps: Deps = browserDeps()) {
    this.local = new Local(userId)
  }

  /** Browser wiring; returns the function that undoes it. */
  start(): () => void {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`housecheck-${this.userId}`)
      this.channel.onmessage = (e: MessageEvent<string>) => { if (this.listeners.has(e.data)) void this.reload(e.data) }
    }
    const wake = () => {
      if (document.visibilityState === 'hidden') return
      this.backoff = 0
      for (const id of this.listeners.keys()) this.wantsPull.add(id)
      void this.sync()
    }
    const repaint = () => { for (const id of this.listeners.keys()) void this.reload(id) }
    window.addEventListener('online', wake)
    window.addEventListener('online', repaint)
    window.addEventListener('offline', repaint)
    document.addEventListener('visibilitychange', wake)
    this.stops.push(() => {
      window.removeEventListener('online', wake)
      window.removeEventListener('online', repaint)
      window.removeEventListener('offline', repaint)
      document.removeEventListener('visibilitychange', wake)
    })
    // Asks the browser not to clean this site's data when space runs low.
    void navigator.storage?.persist?.().catch(() => false)
    void this.sync()
    return () => void this.close()
  }
  async close() {
    this.closed = true
    this.stops.splice(0).forEach((f) => f())
    if (this.timer) clearTimeout(this.timer)
    this.channel?.close()
    this.channel = null
    await this.running?.catch(() => {})
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
    await this.local.close()
  }

  // --- reading -------------------------------------------------------------------------------------------------

  snapshot = (id: string): Snapshot => this.snapshots.get(id) ?? EMPTY
  /** Loads the inspection from the device, then refreshes it from the server when there is a connection. */
  subscribe(id: string, listener: () => void): () => void {
    const set = this.listeners.get(id) ?? new Set()
    this.listeners.set(id, set.add(listener))
    if (set.size === 1) {
      void this.reload(id)
      this.wantsPull.add(id)
      void this.sync()
    }
    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(id)
    }
  }
  /** Inspections kept on this device. */
  knownInspections() {
    return this.local.read((db) => db.getAllKeys('inspections'))
  }

  /** Resolves when the screen shows at least what is on disk now, even if a newer reload overtakes this one. */
  private reload(id: string): Promise<void> {
    const mine: Promise<void> = Promise.resolve().then(() => this.load(id, () => this.reloads.get(id) === mine)).then(() => {
      const newest = this.reloads.get(id)
      return newest === mine ? undefined : newest
    })
    this.reloads.set(id, mine)
    return mine
  }
  private async load(id: string, isNewest: () => boolean) {
    let next: Snapshot
    try {
      const { base, known, ops, photos, conflicts } = await this.local.read(async (db) => {
        const tx = db.transaction(['inspections', 'answers', 'ops', 'photos', 'conflicts'])
        const [base, known, ops, photos, conflicts] = await Promise.all([
          tx.objectStore('inspections').get(id), tx.objectStore('answers').index('inspection').getAll(id), tx.objectStore('ops').index('inspection').getAll(id),
          tx.objectStore('photos').index('inspection').getAll(id), tx.objectStore('conflicts').index('inspection').getAll(id),
        ])
        return { base, known, ops, photos, conflicts }
      })
      if (!base) next = { state: null, error: this.signedOut ? SIGNED_OUT : this.blocked.get(id) ?? (this.backoff ? FIRST_OPEN : null) }
      else {
        const pending = ops.map((o) => o.op)
        const now = pending.reduce(applyToBase, base)
        next = {
          error: null,
          state: {
            id, requestNumber: now.requestNumber, status: now.status, returnNote: now.returnNote, address: now.address, checklist: now.checklist,
            packageLevel: now.packageLevel, context: now.context, setupConfirmed: now.setupConfirmed, rooms: now.rooms,
            ...foldAnswers(known, pending, conflicts),
            photos: await this.toLocalPhotos(id, photos),
            conflicts: conflicts.map(toConflict),
            save: this.saveState(id, ops, photos),
            online: globalThis.navigator?.onLine !== false && this.backoff === 0,
          },
        }
      }
    } catch {
      next = { state: this.snapshot(id).state, error: 'Браузърът не дава достъп до паметта на устройството. Излезте от частен режим или презаредете страницата.' }
    }
    if (!isNewest() || this.closed) return
    this.snapshots.set(id, next)
    this.listeners.get(id)?.forEach((l) => l())
  }
  private saveState(id: string, ops: OpRow[], photos: PhotoRow[]): SaveState {
    const waiting = photos.filter((p) => !p.uploaded && !p.deleted)
    const count = ops.length + waiting.length
    const failed = [...ops, ...waiting].find((x) => x.failure)?.failure?.message
    const message = this.storageError ?? this.blocked.get(id) ?? (count ? (this.signedOut ? SIGNED_OUT : null) ?? failed : undefined)
    if (message) return { kind: 'error', count, message }
    return count ? { kind: 'waiting', count } : { kind: 'saved' }
  }
  private async toLocalPhotos(id: string, rows: PhotoRow[]): Promise<LocalPhoto[]> {
    const shown = rows.filter((p) => !p.deleted).sort((a, b) => a.createdAt - b.createdAt)
    const out: LocalPhoto[] = []
    for (const p of shown) {
      let url = this.urls.get(p.id)
      if (!url && p.local) {
        const data = await this.local.read((db) => db.get('blobs', p.id))
        // Another reload may have made it meanwhile.
        url = this.urls.get(p.id)
        if (data && !url) this.urls.set(p.id, (url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }))))
      }
      out.push({
        id: p.id, scope: p.scope, questionKey: p.questionKey, entryId: p.entryId, kind: p.kind, caption: p.caption, annotations: p.annotations, uploaded: p.uploaded,
        // Without marks: the screen draws them from `annotations`.
        url: url ?? `/api/inspections/${id}/photos/${p.id}?v=report`,
      })
    }
    return out
  }

  // --- writing -------------------------------------------------------------------------------------------------

  /** One durable transaction, then screen and synchronisation. A failure is shown and thrown, never swallowed. */
  private async mutate<T>(id: string, fn: (tx: WriteTx) => Promise<T>): Promise<T> {
    const stores: Parameters<Local['write']>[0] = ['inspections', 'answers', 'ops', 'photos', 'blobs', 'conflicts']
    try {
      let out: T
      try {
        out = await this.local.write(stores, fn)
      } catch (e) {
        if (!isQuota(e) || !(await this.freeUploadedCopies())) throw e
        out = await this.local.write(stores, fn)
      }
      this.storageError = null
      await this.changed(id)
      // While the connection is down the retry timer decides, not every tap.
      if (!this.backoff || this.running) void this.sync()
      return out
    } catch (e) {
      if (e instanceof UserError) throw e
      this.storageError = isQuota(e) ? NO_SPACE : NOT_SAVED
      await this.reload(id)
      throw new Error(this.storageError, { cause: e })
    }
  }
  private async changed(id: string) {
    this.channel?.postMessage(id)
    await this.reload(id)
  }
  /** Copies of pictures the server already has are the only thing ever evicted. */
  private async freeUploadedCopies(): Promise<boolean> {
    return this.local.write(['photos', 'blobs'], async (tx) => {
      let freed = false
      for (const p of await tx.objectStore('photos').getAll())
        if (p.uploaded && p.local) {
          await tx.objectStore('blobs').delete(p.id)
          await tx.objectStore('photos').put({ ...p, local: false })
          freed = true
        }
      return freed
    }).catch(() => false)
  }
  private async enqueue(tx: WriteTx, inspectionId: string, body: SyncOpBody, id = uuid()) {
    const op: SyncOp = { ...body, id, at: now() }
    await tx.objectStore('ops').add({ inspectionId, op, attempts: 0, failure: null })
  }
  private async current(tx: WriteTx, id: string): Promise<Base> {
    const base = await tx.objectStore('inspections').get(id)
    if (!base) throw new UserError('Огледът още се зарежда. Опитайте отново след малко.')
    const ops = await tx.objectStore('ops').index('inspection').getAll(id)
    return ops.map((o) => o.op).reduce(applyToBase, base)
  }

  confirmSetup(id: string, context: InspectionContext, rooms: Room[]) {
    return this.mutate(id, async (tx) => {
      const before = await this.current(tx, id)
      const removedRoomIds = before.rooms.filter((r) => !rooms.some((x) => x.id === r.id)).map((r) => r.id)
      await this.enqueue(tx, id, { t: 'setup', context, rooms: rooms.map((r) => ({ id: r.id, kind: r.kind, name: r.name.trim(), sortOrder: r.sortOrder })), removedRoomIds })
    })
  }
  addRoom(id: string, kind: string, name: string): Promise<Room> {
    return this.mutate(id, async (tx) => {
      const { rooms } = await this.current(tx, id)
      const room: Room = { id: uuid(), kind, name: name.trim(), sortOrder: Math.max(-1, ...rooms.map((r) => r.sortOrder)) + 1 }
      await this.enqueue(tx, id, { t: 'room.add', room })
      return room
    })
  }
  renameRoom(id: string, roomId: string, name: string) {
    if (!name.trim()) return Promise.reject(new UserError('Напишете име на помещението.'))
    return this.mutate(id, (tx) => this.enqueue(tx, id, { t: 'room.rename', roomId, name: name.trim() }))
  }
  removeRoom(id: string, roomId: string) {
    return this.mutate(id, (tx) => this.enqueue(tx, id, { t: 'room.remove', roomId }))
  }

  setAnswer(id: string, scope: string, questionKey: string, value: AnswerValue | null) {
    return this.writeAnswer(id, scope, questionKey, { value })
  }
  setNote(id: string, scope: string, questionKey: string, note: string) {
    return this.writeAnswer(id, scope, questionKey, { note: note.trim() ? note : null })
  }
  private writeAnswer(id: string, scope: string, questionKey: string, patch: { value?: AnswerValue | null; note?: string | null }) {
    return this.mutate(id, async (tx) => {
      const key: [string, string, string] = [id, scope, questionKey]
      const known = await tx.objectStore('answers').get(key)
      const conflict = await tx.objectStore('conflicts').get(key)
      const last = (await tx.objectStore('ops').index('inspection').getAll(id)).findLast((o) => o.op.t === 'answer' && o.op.scope === scope && o.op.questionKey === questionKey)
      const lastOp = last?.op.t === 'answer' ? last.op : null
      const seen = lastOp ?? conflict?.mine ?? known
      const next = { value: seen?.value ?? null, note: seen?.note ?? null, ...patch }
      if (sameValue(next, { value: seen?.value ?? null, note: seen?.note ?? null })) return
      if (conflict && !lastOp) {
        // Undecided: the change stays on this side of the conflict until the engineer chooses.
        await tx.objectStore('conflicts').put({ ...conflict, mine: next })
        return
      }
      if (last && lastOp && last.attempts === 0) {
        // Never left the device: the same operation can carry the newer value.
        await tx.objectStore('ops').put({ ...last, op: { ...lastOp, ...next, at: now() } })
        return
      }
      if (last && lastOp && last.failure) {
        // Refused, so never applied. The new write takes its place instead of being overtaken by a later retry.
        await tx.objectStore('ops').delete(last.seq!)
        await this.enqueue(tx, id, { t: 'answer', scope, questionKey, ...next, baseRev: lastOp.baseRev, prevOpId: lastOp.prevOpId })
        return
      }
      await this.enqueue(tx, id, { t: 'answer', scope, questionKey, ...next, baseRev: known?.rev ?? 0, prevOpId: lastOp?.id ?? null })
    })
  }
  resolveConflict(id: string, conflictId: string, keep: 'mine' | 'theirs') {
    return this.mutate(id, async (tx) => {
      const c = (await tx.objectStore('conflicts').index('inspection').getAll(id)).find((x) => answerKey(x.scope, x.questionKey) === conflictId)
      if (!c) return
      await tx.objectStore('conflicts').delete([id, c.scope, c.questionKey])
      if (keep === 'mine')
        await this.enqueue(tx, id, { t: 'answer', scope: c.scope, questionKey: c.questionKey, ...c.mine, baseRev: c.theirs.rev, prevOpId: null, resolves: true })
    })
  }

  async addPhotos(id: string, files: File[], target: { scope: string; questionKey?: string; entryId?: string; kind?: 'photo' | 'plan' }): Promise<LocalPhoto[]> {
    const added: PhotoRow[] = []
    const problems: string[] = []
    // One at a time: phones run out of memory otherwise, and each picture is safe as soon as it is done.
    for (const file of files) {
      let data: ArrayBuffer
      try {
        data = await this.deps.resize(file)
      } catch (e) {
        problems.push(e instanceof Error ? e.message : 'Снимката не можа да се обработи.')
        continue
      }
      const photo: PhotoRow = {
        id: uuid(), inspectionId: id, scope: target.scope, questionKey: target.questionKey ?? null, entryId: target.entryId ?? null, kind: target.kind ?? 'photo',
        caption: null, annotations: [], takenAt: new Date(file.lastModified || Date.now()).toISOString(), createdAt: Date.now() + added.length / 1000,
        uploaded: false, local: true, deleted: false, attempts: 0, failure: null,
      }
      await this.mutate(id, async (tx) => {
        await tx.objectStore('blobs').put(data, photo.id)
        await tx.objectStore('photos').put(photo)
      })
      added.push(photo)
    }
    if (problems.length)
      throw new UserError([...new Set(problems), ...(added.length ? [`Записани са ${added.length} от ${files.length} снимки.`] : [])].join(' '))
    return this.toLocalPhotos(id, added)
  }
  updatePhoto(id: string, photoId: string, patch: { caption?: string | null; annotations?: Annotation[] }) {
    return this.mutate(id, async (tx) => {
      const photo = await tx.objectStore('photos').get(photoId)
      if (!photo) return
      await tx.objectStore('photos').put({ ...photo, ...patch })
      // Before the first upload attempt the picture carries its own caption and marks.
      if (photo.uploaded || photo.attempts > 0) await this.enqueue(tx, id, { t: 'photo.update', photoId, ...patch })
    })
  }
  removePhoto(id: string, photoId: string) {
    return this.mutate(id, async (tx) => {
      const photo = await tx.objectStore('photos').get(photoId)
      if (!photo) return
      for (const row of await tx.objectStore('ops').index('inspection').getAll(id)) {
        if (row.op.t === 'photo.update' && row.op.photoId === photoId) await tx.objectStore('ops').delete(row.seq!)
        // A draft finding must not wait for a picture that will never be sent.
        if (row.op.t === 'finding.create' && !photo.uploaded && row.op.photoIds.includes(photoId))
          await tx.objectStore('ops').put({ ...row, op: { ...row.op, photoIds: row.op.photoIds.filter((x) => x !== photoId) } })
      }
      if (!photo.uploaded && photo.attempts === 0) {
        await tx.objectStore('photos').delete(photoId)
        await tx.objectStore('blobs').delete(photoId)
      } else {
        await tx.objectStore('photos').put({ ...photo, deleted: true })
        await this.enqueue(tx, id, { t: 'photo.remove', photoId })
      }
    })
  }
  createManualFinding(id: string, f: { scope: string; questionKey?: string; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] }) {
    if (!f.title.trim()) return Promise.reject(new UserError('Напишете заглавие на констатацията.'))
    return this.mutate(id, (tx) => this.enqueue(tx, id, { t: 'finding.create', scope: f.scope, questionKey: f.questionKey ?? null, title: f.title.trim(), observed: f.observed, severity: f.severity, photoIds: [...f.photoIds] }))
  }

  // --- synchronisation -----------------------------------------------------------------------------------------

  /** Tries again everything, including what the server refused. */
  async retry(id: string) {
    await this.local.write(['ops', 'photos'], (tx) => clearFailures(tx, id, () => true))
    this.blocked.delete(id)
    this.wantsPull.add(id)
    this.backoff = 0
    await this.changed(id)
    await this.sync()
  }
  /** Sends what is waiting for every inspection of this person. Overlapping calls join; a call during a run causes one more. */
  sync(): Promise<void> {
    if (this.closed) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    if (this.timer) clearTimeout(this.timer)
    this.running = (async () => {
      try {
        do {
          this.again = false
          await this.deps.lock(`housecheck-sync-${this.userId}`, () => this.pass())
        } while (this.again && !this.closed)
        const wasOffline = this.backoff > 0
        this.backoff = 0
        if (wasOffline) this.repaint()
      } catch (e) {
        if (!(e instanceof Offline) && !(e instanceof Stopped)) console.error('sync failed', e)
        this.backoff = Math.min(MAX_BACKOFF_MS, Math.max(2000, this.backoff * 2))
        this.repaint()
      } finally {
        this.running = null
        if (!this.closed) {
          const wait = this.backoff ? this.backoff * (0.8 + Math.random() * 0.4) : TICK_MS
          this.timer = setTimeout(() => void this.tick(), wait)
        }
      }
    })()
    return this.running
  }
  private async tick() {
    const waiting = await this.local.read(async (db) => (await db.count('ops')) + (await db.getAll('photos')).filter((p) => !p.uploaded).length).catch(() => 1)
    if (waiting || this.wantsPull.size) return this.sync()
    if (!this.closed) this.timer = setTimeout(() => void this.tick(), TICK_MS)
  }
  private repaint() {
    for (const id of this.listeners.keys()) void this.reload(id)
  }

  private async pass() {
    const ids = await this.local.read(async (db) => {
      const ops = await db.getAll('ops')
      const photos = await db.getAll('photos')
      return new Set([...this.wantsPull, ...ops.map((o) => o.inspectionId), ...photos.filter((p) => !p.uploaded && !p.deleted).map((p) => p.inspectionId)])
    })
    for (const id of ids) {
      try {
        await this.push(id)
        if (this.wantsPull.has(id) && (await this.pull(id))) await this.push(id)
        this.wantsPull.delete(id)
        if (this.blocked.delete(id)) await this.reload(id)
      } catch (e) {
        if (!(e instanceof Stopped)) throw e
        if (this.signedOut) throw e
        // This inspection is gone for this person; the others go on.
        this.wantsPull.delete(id)
        await this.reload(id)
      }
    }
  }
  private async request(id: string, path: string, init: RequestInit, timeoutMs: number): Promise<{ ok: true; body: unknown } | { ok: false; status: number; failure: Failure }> {
    let res: Response
    let body: unknown
    try {
      res = await this.deps.fetch(`/api/inspections/${id}${path}`, { ...init, cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(timeoutMs) })
      body = await res.json()
    } catch {
      // Also a captive portal answering with its own page.
      throw new Offline()
    }
    this.signedOut = res.status === 401
    if (res.ok) return { ok: true, body }
    const { code = 'error', error: message = 'Сървърът отказа записа.' } = (body ?? {}) as { code?: string; error?: string }
    if (this.signedOut) throw new Stopped()
    if (res.status === 404 || res.status === 403) {
      this.blocked.set(id, res.status === 404 ? UNAVAILABLE : message)
      throw new Stopped()
    }
    if (res.status >= 500 || res.status === 429 || res.status === 408) throw new Offline()
    return { ok: false, status: res.status, failure: { code, message } }
  }

  /** Operations first (rooms before their pictures), then pictures, then operations that waited for pictures. */
  private async push(id: string) {
    const deferred = new Set<string>()
    for (let progress = true; progress && !this.closed; ) {
      progress = (await this.pushOps(id, deferred)) || (await this.pushPhoto(id, deferred))
    }
  }
  private async pushOps(id: string, deferred: Set<string>): Promise<boolean> {
    // Marked as sent before sending: from here on the server may know these ids, so they must not change.
    const batch = await this.local.write(['ops', 'photos'], async (tx) => {
      const waiting = new Set((await tx.objectStore('photos').index('inspection').getAll(id)).filter((p) => !p.uploaded && !p.deleted).map((p) => p.id))
      const rows: OpRow[] = []
      let bytes = 0
      for (const row of await tx.objectStore('ops').index('inspection').getAll(id)) {
        if (row.failure || deferred.has(row.op.id)) continue
        if (row.op.t === 'photo.update' && waiting.has(row.op.photoId)) continue
        if (row.op.t === 'finding.create' && row.op.photoIds.some((p) => waiting.has(p))) continue
        // UTF-8 Cyrillic takes two bytes a letter.
        bytes += JSON.stringify(row.op).length * 2
        if (rows.length && (bytes > BATCH_BYTES || rows.length >= MAX_SYNC_OPS)) break
        rows.push(row)
      }
      for (const row of rows) await tx.objectStore('ops').put({ ...row, attempts: row.attempts + 1 })
      return rows
    })
    if (!batch.length) return false
    const res = await this.request(id, '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: await this.device(), ops: batch.map((r) => r.op) }) }, 30_000)
    const results: SyncResult[] = res.ok
      ? (res.body as SyncResponse).results
      : batch.map((r) => ({ id: r.op.id, status: 'refused', ...res.failure }))
    const byId = new Map(results.map((r) => [r.id, r]))
    await this.local.write(['inspections', 'answers', 'ops', 'photos', 'blobs', 'conflicts'], async (tx) => {
      if (res.ok) {
        const base = await tx.objectStore('inspections').get(id)
        const { status } = res.body as SyncResponse
        if (base && base.status !== status) {
          await tx.objectStore('inspections').put({ ...base, status })
          // Returned or taken over meanwhile: the note and the rest come with a fresh copy.
          this.wantsPull.add(id)
        }
      }
      // What was refused as too early may follow right away.
      if (batch.some((r) => r.op.t === 'setup' && byId.get(r.op.id)?.status === 'applied')) deferred.clear()
      for (const { seq, op } of batch) {
        const r = byId.get(op.id)
        if (r?.status === 'applied') await this.confirm(tx, id, seq!, op, r.rev)
        else if (r?.status === 'conflict' && op.t === 'answer') {
          const key = { inspectionId: id, scope: op.scope, questionKey: op.questionKey }
          await tx.objectStore('ops').delete(seq!)
          await tx.objectStore('answers').put({ ...key, value: r.theirs.value, note: r.theirs.note, rev: r.theirs.rev })
          await tx.objectStore('conflicts').put({ ...key, mine: { value: op.value, note: op.note }, theirs: r.theirs })
        } else if (r?.status === 'refused') {
          const row = await tx.objectStore('ops').get(seq!)
          if (row) await tx.objectStore('ops').put({ ...row, failure: { code: r.code, message: r.message } })
        } else deferred.add(op.id)
      }
    })
    await this.changed(id)
    return true
  }
  private async confirm(tx: WriteTx, id: string, seq: number, op: SyncOp, rev = 0) {
    await tx.objectStore('ops').delete(seq)
    if (op.t === 'answer') {
      const key: [string, string, string] = [id, op.scope, op.questionKey]
      await tx.objectStore('answers').put({ inspectionId: id, scope: op.scope, questionKey: op.questionKey, value: op.value, note: op.note, rev })
      await tx.objectStore('conflicts').delete(key)
    } else if (op.t === 'photo.remove') {
      await tx.objectStore('photos').delete(op.photoId)
      await tx.objectStore('blobs').delete(op.photoId)
      this.forgetUrl(op.photoId)
    } else {
      const base = await tx.objectStore('inspections').get(id)
      if (base) await tx.objectStore('inspections').put(applyToBase(base, op))
    }
  }
  private async pushPhoto(id: string, deferred: Set<string>): Promise<boolean> {
    const next = await this.local.write(['photos', 'blobs'], async (tx) => {
      const rows = (await tx.objectStore('photos').index('inspection').getAll(id)).sort((a, b) => a.createdAt - b.createdAt)
      const photo = rows.find((p) => !p.uploaded && !p.deleted && !p.failure && !deferred.has(p.id))
      if (!photo) return null
      const data = await tx.objectStore('blobs').get(photo.id)
      if (!data) {
        await tx.objectStore('photos').put({ ...photo, failure: { code: 'lost', message: 'Снимка липсва от паметта на устройството. Махнете я и снимайте отново.' } })
        return { photo, data: null }
      }
      await tx.objectStore('photos').put({ ...photo, attempts: photo.attempts + 1 })
      return { photo, data }
    })
    if (!next) return false
    const { photo, data } = next
    if (!data) {
      await this.changed(id)
      return true
    }
    const form = new FormData()
    const { id: photoId, scope, questionKey, entryId, kind, caption, annotations, takenAt } = photo
    form.set('meta', JSON.stringify({ id: photoId, scope, questionKey, entryId, kind, caption, annotations, takenAt }))
    form.set('file', new Blob([data], { type: 'image/jpeg' }), `${photoId}.jpg`)
    const res = await this.request(id, '/photos', { method: 'POST', body: form }, 120_000)
    // Submitted meanwhile: learn the new status in this same pass.
    if (!res.ok && res.failure.code === 'locked') this.wantsPull.add(id)
    if (!res.ok && res.failure.code === 'retry') deferred.add(photoId)
    else
      await this.local.write(['photos'], async (tx) => {
        // Read again: caption, marks or removal may have changed during the upload.
        const row = await tx.objectStore('photos').get(photoId)
        if (row) await tx.objectStore('photos').put(res.ok ? { ...row, uploaded: true, failure: null } : { ...row, failure: res.failure })
      })
    await this.changed(id)
    return true
  }

  /** Takes the server's state for everything without a waiting change here. True when refused changes may be sent again. */
  private async pull(id: string): Promise<boolean> {
    const res = await this.request(id, '', {}, 30_000)
    if (!res.ok) throw new Offline()
    const { answers, photos, ...base } = res.body as Bootstrap
    if (base.userId !== this.userId) {
      // Someone else signed in on this device: nothing of theirs is stored here and nothing of ours is sent as theirs.
      this.signedOut = true
      throw new Stopped()
    }
    const unlocked = await this.local.write(['inspections', 'answers', 'ops', 'photos', 'blobs', 'conflicts'], async (tx) => {
      const ops = await tx.objectStore('ops').index('inspection').getAll(id)
      const pendingAnswers = new Set(ops.flatMap(({ op }) => (op.t === 'answer' ? [answerKey(op.scope, op.questionKey)] : [])))
      const pendingPhotos = new Set(ops.flatMap(({ op }) => (op.t === 'photo.update' || op.t === 'photo.remove' ? [op.photoId] : [])))
      await tx.objectStore('inspections').put(base)

      const server = new Map(answers.map((a) => [answerKey(a.scope, a.questionKey), a]))
      for (const a of answers) {
        const key = answerKey(a.scope, a.questionKey)
        // A waiting change must still be judged against the revision it was based on.
        if (pendingAnswers.has(key)) continue
        await tx.objectStore('answers').put({ inspectionId: id, scope: a.scope, questionKey: a.questionKey, value: a.value, note: a.note, rev: a.rev })
        const conflict = await tx.objectStore('conflicts').get([id, a.scope, a.questionKey])
        if (conflict) await tx.objectStore('conflicts').put({ ...conflict, theirs: { value: a.value, note: a.note, rev: a.rev, answeredAt: a.answeredAt } })
      }
      for (const a of await tx.objectStore('answers').index('inspection').getAll(id)) {
        const key = answerKey(a.scope, a.questionKey)
        if (!server.has(key) && !pendingAnswers.has(key)) await tx.objectStore('answers').delete([id, a.scope, a.questionKey])
      }

      const onServer = new Set(photos.map((p) => p.id))
      for (const [n, p] of photos.entries()) {
        const row = await tx.objectStore('photos').get(p.id)
        if (!row) await tx.objectStore('photos').put({ ...p, inspectionId: id, takenAt: now(), createdAt: n, uploaded: true, local: false, deleted: false, attempts: 0, failure: null })
        // The upload arrived although its answer was lost.
        else await tx.objectStore('photos').put({ ...row, ...(pendingPhotos.has(p.id) ? {} : p), uploaded: true, failure: null })
      }
      for (const row of await tx.objectStore('photos').index('inspection').getAll(id))
        if (row.uploaded && !onServer.has(row.id) && !pendingPhotos.has(row.id)) {
          await tx.objectStore('photos').delete(row.id)
          await tx.objectStore('blobs').delete(row.id)
          this.forgetUrl(row.id)
        }
      return ACCEPTS_SETUP.includes(base.status) && (await clearFailures(tx, id, (f) => f.code === 'locked'))
    })
    this.wantsPull.delete(id)
    await this.changed(id)
    return unlocked
  }
  private forgetUrl(photoId: string) {
    const url = this.urls.get(photoId)
    if (url) URL.revokeObjectURL(url)
    this.urls.delete(photoId)
  }
  private device(): Promise<string> {
    return (this.deviceId ??= this.local.write(['kv'], async (tx) => {
      const known = await tx.objectStore('kv').get('deviceId')
      if (known) return known
      const id = uuid()
      await tx.objectStore('kv').put(id, 'deviceId')
      return id
    }))
  }
}
/** A message for the person at the screen; not a storage problem. */
export class UserError extends Error {}

async function clearFailures(tx: WriteTx, id: string, which: (f: Failure) => boolean): Promise<boolean> {
  let any = false
  for (const row of await tx.objectStore('ops').index('inspection').getAll(id))
    if (row.failure && which(row.failure)) {
      await tx.objectStore('ops').put({ ...row, failure: null })
      any = true
    }
  for (const row of await tx.objectStore('photos').index('inspection').getAll(id))
    if (row.failure && which(row.failure)) {
      await tx.objectStore('photos').put({ ...row, failure: null })
      any = true
    }
  return any
}
