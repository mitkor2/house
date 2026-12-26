import 'fake-indexeddb/auto'
import { randomUUID } from 'node:crypto'
import { afterAll, expect, it, vi } from 'vitest'
import { Engine } from '@/client/inspection/engine'
import { db } from '@/server/db'
import { env } from '@/server/env'
import { context, phonePhoto, runningInspection } from '../helpers/sync-inspection'

const session = vi.hoisted(() => ({ user: null as unknown }))
const createManualFinding = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
vi.mock('@/server/auth/session', () => ({ requireUser: async () => session.user }))
vi.mock('@/server/findings', () => ({ createManualFinding }))
const routes = {
  '': (await import('@/app/api/inspections/[id]/route')).GET,
  sync: (await import('@/app/api/inspections/[id]/sync/route')).POST,
  photos: (await import('@/app/api/inspections/[id]/photos/route')).POST,
}
afterAll(() => db.$disconnect())

it('device store and real API: a lossy network, restarts and 20 photos end in exactly one copy of everything', async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  const { engineer, inspection } = await runningInspection()
  session.user = engineer
  // Repeatable pseudo-random faults: a third of requests vanish, a third are processed but their answer is lost.
  let seed = 7
  let faults = true
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const net = (async (url: string, init: RequestInit = {}) => {
    const roll = faults ? rnd() : 1
    if (roll < 0.33) throw new TypeError('Failed to fetch')
    const { origin } = new URL(env().APP_URL)
    const name = (url.split('/')[4] ?? '') as keyof typeof routes
    const res = await routes[name](new Request(origin + url, { method: init.method, body: init.body, headers: { ...(init.headers as Record<string, string>), Origin: origin } }), { params: Promise.resolve({ id: inspection.id }) })
    if (roll < 0.66) throw new TypeError('network changed')
    return res
  }) as unknown as typeof fetch
  const boot = async () => {
    const e = new Engine(engineer.id, { fetch: net, resize: (f) => f.arrayBuffer(), lock: (_n, fn) => fn() })
    e.subscribe(inspection.id, () => {})
    await vi.waitFor(async () => { await e.sync(); expect(e.snapshot(inspection.id).state).not.toBeNull() }, 20_000)
    return e
  }
  let e = await boot()
  const rooms = [0, 1].map((n) => ({ id: randomUUID(), kind: 'bedroom', name: `Спалня ${n + 1}`, sortOrder: n }))
  await e.confirmSetup(inspection.id, context, rooms)
  const attached: string[] = []
  // The findings module drops photo ids it does not know, so every picture must be stored before its finding is handed over.
  createManualFinding.mockImplementation(async (...[tx, f]) => {
    const { photoIds } = f as { photoIds: string[] }
    expect(await (tx as typeof db).photo.count({ where: { id: { in: photoIds } } })).toBe(photoIds.length)
  })
  for (let n = 0; n < 20; n++) {
    const scope = rooms[n % 2]!.id
    const [photo] = await e.addPhotos(inspection.id, [new File([new Uint8Array(await phonePhoto(n))], `${n}.jpg`)], { scope, questionKey: 'walls' })
    await e.setAnswer(inspection.id, scope, 'walls', { t: 'choice', v: n % 3 ? 'Добро' : 'Много добро' })
    await e.setNote(inspection.id, scope, 'walls', `бележка ${n}`)
    attached.push(photo!.id)
    if (n === 5) await e.createManualFinding(inspection.id, { scope, title: 'Пукнатина', observed: 'Над прозореца', severity: 'yellow', photoIds: attached })
    if (n % 7 === 6) {
      await e.close()
      e = await boot()
    }
  }
  faults = false
  await vi.waitFor(async () => { await e.sync(); expect(e.snapshot(inspection.id).state!.save).toEqual({ kind: 'saved' }) }, 20_000)
  const final = e.snapshot(inspection.id).state!
  expect(final.conflicts).toEqual([])
  expect(createManualFinding).toHaveBeenCalledTimes(1)
  expect(createManualFinding.mock.calls[0]![1]).toMatchObject({ title: 'Пукнатина', photoIds: attached.slice(0, 6) })
  expect(await db.photo.count({ where: { inspectionId: inspection.id } })).toBe(20)
  const answers = await db.answer.findMany({ where: { inspectionId: inspection.id }, orderBy: { note: 'asc' } })
  expect(answers).toMatchObject([{ note: 'бележка 18', value: { v: 'Много добро' } }, { note: 'бележка 19', value: { v: 'Добро' } }])
  expect(await db.inspectionRoom.count({ where: { inspectionId: inspection.id, deletedAt: null } })).toBe(2)
  await e.close()
}, 60_000)
