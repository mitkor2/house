import 'fake-indexeddb/auto'
import { randomUUID } from 'node:crypto'
import { deleteDB, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { databaseName } from '@/client/inspection/database'
import { Engine, UserError, type Deps } from '@/client/inspection/engine'
import type { InspectionState } from '@/client/inspection/types'
import type { Bootstrap, PhotoMeta, StoredAnswer, SyncOp, SyncResult } from '@/domain/sync'

const ID = randomUUID()
const yes = { t: 'check', v: 'yes' } as const
const no = { t: 'check', v: 'no' } as const

/** Minimal stand-in for the API with a cable that can be cut before or after the server acts. */
class FakeServer {
  mode: 'up' | 'down' | 'lose-answer' = 'up'
  status: Bootstrap['status'] = 'in_progress'
  http: { status: number; code: string; error: string } | null = null
  answers = new Map<string, StoredAnswer & { lastOp: string }>()
  photos = new Map<string, PhotoMeta>()
  rooms: Bootstrap['rooms'] = []
  done = new Map<string, SyncResult>()
  calls: string[] = []
  sent: SyncOp[][] = []
  constructor(public userId: string) {}
  fetch = (async (url: string, init: RequestInit = {}) => {
    this.calls.push(`${init.method ?? 'GET'} ${url.split('/').at(-1)}`)
    if (this.mode === 'down') throw new TypeError('Failed to fetch')
    const body = this.http ?? (init.method !== 'POST' ? this.bootstrap() : url.endsWith('/sync') ? this.sync(JSON.parse(String(init.body)).ops) : this.photo(init.body as FormData))
    if (this.mode === 'lose-answer') throw new TypeError('network changed')
    return Response.json(structuredClone(body), { status: this.http?.status ?? 200 })
  }) as unknown as typeof fetch
  bootstrap(): Bootstrap {
    return {
      userId: this.userId, id: ID, requestNumber: 'HC-1', status: this.status, returnNote: null, address: 'София', packageLevel: 'detailed', checklist: { rooms: {} } as never,
      context: { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 1, above20m: false, hasGas: false, hasPlan: false }, setupConfirmed: false,
      rooms: this.rooms, answers: [...this.answers].map(([k, a]) => ({ scope: k.split('|')[0]!, questionKey: k.split('|')[1]!, ...a })), photos: [...this.photos.values()],
    }
  }
  sync(ops: SyncOp[]) {
    this.sent.push(ops)
    const results = ops.map((op): SyncResult => {
      const seen = this.done.get(op.id)
      if (seen) return seen
      if (this.status === 'submitted') return { id: op.id, status: 'refused', code: 'locked', message: 'Огледът вече е предаден.' }
      const r = this.apply(op)
      if (r.status !== 'retry' && r.status !== 'refused') this.done.set(op.id, r)
      return r
    })
    return { status: this.status, results }
  }
  private apply(op: SyncOp): SyncResult {
    if (op.t === 'room.add') this.rooms = [...this.rooms, op.room]
    if (op.t === 'photo.remove') this.photos.delete(op.photoId)
    if (op.t === 'photo.update') {
      const p = this.photos.get(op.photoId)
      if (!p) return { id: op.id, status: 'retry', code: 'retry', message: '' }
      Object.assign(p, op.caption === undefined ? {} : { caption: op.caption })
    }
    if (op.t !== 'answer') return { id: op.id, status: 'applied' }
    if (op.questionKey === 'bad') return { id: op.id, status: 'refused', code: 'invalid', message: 'Този въпрос не е в чек-листа.' }
    const key = `${op.scope}|${op.questionKey}`
    const row = this.answers.get(key)
    if (row && op.baseRev !== row.rev && op.prevOpId !== row.lastOp) return { id: op.id, status: 'conflict', theirs: row }
    const rev = (row?.rev ?? 0) + 1
    this.answers.set(key, { value: op.value, note: op.note, rev, answeredAt: op.at, lastOp: op.id })
    return { id: op.id, status: 'applied', rev }
  }
  private photo(form: FormData) {
    const meta = JSON.parse(String(form.get('meta'))) as PhotoMeta
    if (!this.photos.has(meta.id)) this.photos.set(meta.id, meta)
    return { id: meta.id }
  }
}

let user: string
let server: FakeServer
let engines: Engine[]
const boot = (over: Partial<Deps> = {}, u = user) => {
  const e = new Engine(u, { fetch: server.fetch, resize: async (f) => f.arrayBuffer(), lock: (_n, fn) => fn(), ...over })
  engines.push(e)
  return e
}
/** Opens the inspection and waits for what is on the device (and the network, if it is there). */
async function open(e: Engine): Promise<InspectionState> {
  e.subscribe(ID, () => {})
  await e.sync()
  await vi.waitFor(() => expect(e.snapshot(ID).state).not.toBeNull())
  return e.snapshot(ID).state!
}
const state = (e: Engine) => e.snapshot(ID).state!
const saved = (e: Engine) => vi.waitFor(async () => { await e.sync(); expect(state(e).save).toEqual({ kind: 'saved' }) }, 4000)
const file = (n: number) => new File([`picture ${n}`], `${n}.jpg`, { type: 'image/jpeg' })

beforeEach(() => { user = randomUUID(); server = new FakeServer(user); engines = []; vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:${randomUUID()}`, revokeObjectURL: () => {} })) })
afterEach(async () => { for (const e of engines) await e.close(); await deleteDB(databaseName(user)) })

describe('offline store', () => {
  it('has a change on disk before its promise resolves, and shows it after a restart without a connection', async () => {
    const e = boot()
    await open(e)
    server.mode = 'down'
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    const db = await openDB(databaseName(user))
    expect(await db.count('ops')).toBe(1)
    db.close()
    const room = await e.addRoom(ID, 'bedroom', ' Спалня 1 ')
    await e.addPhotos(ID, [file(1), file(2)], { scope: room.id })
    expect(state(e).save).toEqual({ kind: 'waiting', count: 4 })
    await e.close()

    const again = boot()
    const s = await open(again)
    expect(s.answers).toEqual([{ scope: 'general', questionKey: 'entry_ok', value: yes, note: null }])
    expect(s.rooms).toMatchObject([{ id: room.id, name: 'Спалня 1' }])
    expect(s.photos).toMatchObject([{ uploaded: false, url: expect.stringMatching(/^blob:/) }, { uploaded: false }])
    expect(s.save).toEqual({ kind: 'waiting', count: 4 })

    server.mode = 'up'
    await saved(again)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: yes, rev: 1 })
    expect(server.photos.size).toBe(2)
  })
  it('replays the same operation after a lost answer and never reuses its id for a newer value', async () => {
    const e = boot()
    await open(e)
    server.mode = 'lose-answer'
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await e.sync()
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: yes, rev: 1 })
    await e.addPhotos(ID, [file(1)], { scope: 'general' })
    server.mode = 'down'
    await e.setAnswer(ID, 'general', 'entry_ok', no)
    server.mode = 'lose-answer'
    await e.sync()
    server.mode = 'up'
    await saved(e)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: no, rev: 2 })
    expect(state(e).conflicts).toEqual([])
    expect(server.photos.size).toBe(1)
  })
  it('sends only the last value of an answer edited many times before a connection', async () => {
    const e = boot()
    await open(e)
    server.mode = 'down'
    // The failed first attempt counts as sent, so it stays; the following edits share one more operation.
    for (const v of [yes, no, yes, no]) await e.setAnswer(ID, 'general', 'entry_ok', v)
    await e.setNote(ID, 'general', 'entry_ok', 'драскотина')
    expect((state(e).save as { count: number }).count).toBeLessThanOrEqual(2)
    server.mode = 'up'
    await saved(e)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: no, note: 'драскотина' })
  })
  it('shows a conflict with both versions, keeps later edits on this side and applies the choice', async () => {
    const e = boot()
    await open(e)
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await saved(e)
    const other = (value: typeof yes | typeof no, rev: number) => server.answers.set('general|entry_ok', { value, note: 'друг телефон', rev, answeredAt: new Date().toISOString(), lastOp: randomUUID() })
    other(no, 2)
    await e.setAnswer(ID, 'general', 'entry_ok', { t: 'na' })
    await saved(e)
    expect(state(e).conflicts).toMatchObject([{ scope: 'general', questionKey: 'entry_ok', mine: { value: { t: 'na' }, note: null }, theirs: { value: no, note: 'друг телефон' } }])
    await e.setNote(ID, 'general', 'entry_ok', 'моя бележка')
    await saved(e)
    expect(server.answers.get('general|entry_ok')!.value).toEqual(no)
    expect(state(e).answers[0]).toMatchObject({ value: { t: 'na' }, note: 'моя бележка' })
    await e.resolveConflict(ID, state(e).conflicts[0]!.id, 'mine')
    await saved(e)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: { t: 'na' }, note: 'моя бележка', rev: 3 })
    expect(state(e).conflicts).toEqual([])

    other(yes, 4)
    await e.setAnswer(ID, 'general', 'entry_ok', no)
    await saved(e)
    await e.resolveConflict(ID, state(e).conflicts[0]!.id, 'theirs')
    expect(state(e).answers[0]).toMatchObject({ value: yes, note: 'друг телефон' })
    await e.setAnswer(ID, 'general', 'entry_ok', no)
    await saved(e)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: no, rev: 5 })
  })
  it('a refresh from the server never hides or rebases a waiting change', async () => {
    const e = boot()
    await open(e)
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await saved(e)
    server.mode = 'down'
    await e.setAnswer(ID, 'general', 'entry_ok', { t: 'na' })
    await e.sync()
    server.answers.set('general|entry_ok', { value: no, note: null, rev: 2, answeredAt: new Date().toISOString(), lastOp: randomUUID() })
    server.answers.set('general|other', { value: no, note: null, rev: 1, answeredAt: new Date().toISOString(), lastOp: randomUUID() })
    const s = await (await e.close(), server.mode = 'up', open(boot()))
    expect(s.conflicts).toHaveLength(1)
    expect(s.answers).toHaveLength(2)
  })
  it('keeps and shows what a submitted inspection refused, and sends it once returned', async () => {
    const e = boot()
    await open(e)
    server.status = 'submitted'
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await vi.waitFor(() => expect(state(e).save).toEqual({ kind: 'error', count: 1, message: 'Огледът вече е предаден.' }))
    expect(state(e)).toMatchObject({ status: 'submitted', answers: [{ value: yes }] })
    await e.close()
    server.status = 'returned'
    const again = boot()
    await open(again)
    await saved(again)
    expect(server.answers.get('general|entry_ok')).toMatchObject({ value: yes })
  })
  it('a refused operation does not hold back the others and can be replaced', async () => {
    const e = boot()
    await open(e)
    await e.setAnswer(ID, 'general', 'bad', yes)
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await vi.waitFor(() => expect(state(e).save).toMatchObject({ kind: 'error', count: 1, message: 'Този въпрос не е в чек-листа.' }))
    expect(server.answers.has('general|entry_ok')).toBe(true)
    await e.setAnswer(ID, 'general', 'bad', no)
    await e.sync()
    expect(state(e).save).toMatchObject({ kind: 'error', count: 1 })
  })
  it('edits and removes photos before, during and after upload', async () => {
    const e = boot()
    await open(e)
    server.mode = 'down'
    const [a, b, c] = await e.addPhotos(ID, [file(1), file(2), file(3)], { scope: 'general', questionKey: 'entry_ok' })
    await e.updatePhoto(ID, a!.id, { caption: 'Ключалка' })
    await e.removePhoto(ID, b!.id)
    await e.createManualFinding(ID, { scope: 'general', title: 'Луфт', observed: '', severity: 'yellow', photoIds: [a!.id, c!.id] })
    await e.removePhoto(ID, c!.id)
    server.mode = 'up'
    await saved(e)
    expect([...server.photos.values()]).toMatchObject([{ id: a!.id, caption: 'Ключалка' }])
    const finding = server.sent.flat().find((o) => o.t === 'finding.create')
    expect(finding).toMatchObject({ photoIds: [a!.id] })
    // The finding was sent only after its picture.
    expect(server.calls.indexOf('POST photos')).toBeLessThan(server.calls.lastIndexOf('POST sync'))
    await e.updatePhoto(ID, a!.id, { caption: 'Брава' })
    await saved(e)
    expect(server.photos.get(a!.id)!.caption).toBe('Брава')
    await e.removePhoto(ID, a!.id)
    await saved(e)
    expect(server.photos.size).toBe(0)
  })
  it('tells the engineer which photos were not taken and why, and keeps the others', async () => {
    const e = boot({ resize: async (f) => { if (f.name.endsWith('.heic')) throw new Error('Формат HEIC.'); return f.arrayBuffer() } })
    await open(e)
    const failed = e.addPhotos(ID, [file(1), new File(['x'], 'IMG.heic')], { scope: 'general' })
    // The screen shows the text of a UserError only; anything else reads as a full device.
    await expect(failed).rejects.toBeInstanceOf(UserError)
    await expect(failed).rejects.toThrow('Формат HEIC. Записани са 1 от 2 снимки.')
    expect(state(e).photos).toHaveLength(1)
  })
  it('reports a full device, and only ever evicts copies the server already has', async () => {
    const e = boot()
    await open(e)
    const [old] = await e.addPhotos(ID, [file(1)], { scope: 'general' })
    await saved(e)
    server.mode = 'down'
    const [fresh] = await e.addPhotos(ID, [file(2)], { scope: 'general' })
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError') })
    await e.addPhotos(ID, [file(3)], { scope: 'general' })
    expect(state(e).photos.map((p) => [p.id, p.url.startsWith('blob:')])).toContainEqual([fresh!.id, true])
    const db = await openDB(databaseName(user))
    expect(await db.getAllKeys('blobs')).not.toContain(old!.id)
    expect(await db.count('blobs')).toBe(2)
    db.close()
    put.mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    await expect(e.addPhotos(ID, [file(4)], { scope: 'general' })).rejects.toThrow('Няма място')
    put.mockRestore()
    expect(state(e).save).toMatchObject({ kind: 'error', message: expect.stringContaining('Няма място') })
    expect(state(e).photos).toHaveLength(3)
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    expect(state(e).save.kind).toBe('waiting')
  })
  it('says so when the session ended, the inspection moved away or was never opened here', async () => {
    const e = boot()
    await open(e)
    server.http = { status: 401, code: 'unauthenticated', error: '' }
    await e.setAnswer(ID, 'general', 'entry_ok', yes)
    await vi.waitFor(() => expect(state(e).save).toMatchObject({ kind: 'error', count: 1, message: expect.stringContaining('Влезте отново') }))
    server.http = { status: 404, code: 'not_found', error: '' }
    await e.retry(ID)
    expect(state(e).save).toMatchObject({ kind: 'error', count: 1, message: expect.stringContaining('не е достъпен') })
    server.http = null
    await e.retry(ID)
    expect(state(e).save).toEqual({ kind: 'saved' })
    await e.close()
    // Another person on the same device sees nothing of it.
    server.mode = 'down'
    const other = boot({}, randomUUID())
    other.subscribe(ID, () => {})
    await vi.waitFor(() => expect(other.snapshot(ID).error).toContain('още не е отварян'))
    expect(other.snapshot(ID).state).toBeNull()
  })
  it('shows that a visit moved to a colleague even when nothing is waiting', async () => {
    const e = boot()
    await open(e)
    server.http = { status: 404, code: 'not_found', error: '' }
    await e.retry(ID)
    expect(state(e)).toMatchObject({ address: 'София', save: { kind: 'error', count: 0, message: expect.stringContaining('не е достъпен') } })
  })
  it('does not store another account’s answer to our request', async () => {
    server.userId = randomUUID()
    const e = boot()
    e.subscribe(ID, () => {})
    await vi.waitFor(() => expect(e.snapshot(ID).error).toContain('Влезте отново'))
    expect(await e.knownInspections()).toEqual([])
  })
})
