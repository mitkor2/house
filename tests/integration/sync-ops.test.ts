import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncOp } from '@/domain/sync'
import { db } from '@/server/db'
import { bootstrapInspection } from '@/server/inspections/bootstrap'
import { loadInspectionInput } from '@/server/inspections/load'
import { syncInspection } from '@/server/inspections/sync'
import { transition } from '@/server/workflow/transition'
import { createUser } from '../helpers/factory'
import { asSession, context, op, room, runningInspection, scheduledRequest } from '../helpers/sync-inspection'

const createManualFinding = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
vi.mock('@/server/findings', () => ({ createManualFinding }))
beforeEach(() => { createManualFinding.mockClear() })
afterAll(() => db.$disconnect())

const deviceId = randomUUID()
type Running = Awaited<ReturnType<typeof runningInspection>>
const send = (i: Running, ops: SyncOp[], device = deviceId) => syncInspection(i.inspection.id, i.engineer, { deviceId: device, ops })
const yes = { t: 'check', v: 'yes' } as const
const no = { t: 'check', v: 'no' } as const
const answer = (value: typeof yes | typeof no | null, over: Partial<Extract<SyncOp, { t: 'answer' }>> = {}) =>
  op({ t: 'answer', scope: 'general', questionKey: 'entry_ok', value, note: null, baseRev: 0, prevOpId: null, ...over }, over.id)
const stored = (i: Running, questionKey = 'entry_ok') => db.answer.findMany({ where: { inspectionId: i.inspection.id, questionKey } })

describe('device operations', () => {
  it('applies a batch once, whatever is replayed or sent twice at the same time', async () => {
    const i = await runningInspection()
    const r = room()
    const ops = [
      op({ t: 'setup', context: { ...context, stage: 'new' }, rooms: [r], removedRoomIds: [] }),
      op({ t: 'answer', scope: r.id, questionKey: 'room_size', value: { t: 'dimensions', fact: { length: 4000, width: 3000, height: 2510 } }, note: 'до прозореца', baseRev: 0, prevOpId: null }),
      answer(yes),
    ]
    const [a, b] = await Promise.all([send(i, ops), send(i, ops)])
    expect(a.results.map((x) => x.status)).toEqual(['applied', 'applied', 'applied'])
    expect(b.results).toEqual(a.results)
    expect((await send(i, ops)).results).toEqual(a.results)
    expect(await db.syncOp.count({ where: { inspectionId: i.inspection.id } })).toBe(3)
    expect(await db.answer.count({ where: { inspectionId: i.inspection.id } })).toBe(2)
    expect((await stored(i))[0]!.rev).toBe(1)
    const state = await bootstrapInspection(i.inspection.id, i.engineer)
    expect(state).toMatchObject({ setupConfirmed: true, context: { stage: 'new' }, rooms: [r] })
    // Random ids may spell „fee“.
    expect(JSON.stringify({ ...state, checklist: null }).replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, '')).not.toMatch(/cents|fee|phone|internal/i)
  })
  it('accepts a chain of offline edits and reports a change made on another device as a conflict', async () => {
    const i = await runningInspection()
    const first = answer(yes)
    const second = answer(no, { prevOpId: first.id })
    expect((await send(i, [first, second])).results).toMatchObject([{ status: 'applied', rev: 1 }, { status: 'applied', rev: 2 }])

    // Another device still at revision 1.
    const stale = answer(yes, { baseRev: 1, note: 'друго устройство' })
    const after = answer(yes, { baseRev: 1, prevOpId: stale.id, note: 'още нещо' })
    const { results } = await send(i, [stale, after], randomUUID())
    expect(results).toMatchObject([
      { status: 'conflict', theirs: { value: no, note: null, rev: 2 } }, { status: 'conflict', theirs: { value: no, rev: 2 } },
    ])
    expect((await stored(i))[0]).toMatchObject({ value: no, rev: 2 })
    // The same content is not a conflict.
    expect((await send(i, [answer(no, { baseRev: 1 })])).results).toMatchObject([{ status: 'applied', rev: 2 }])
    // The engineer's explicit choice, based on what they were shown.
    expect((await send(i, [answer(yes, { baseRev: 2, resolves: true })])).results).toMatchObject([{ status: 'applied', rev: 3 }])
    expect((await stored(i))[0]).toMatchObject({ value: yes, rev: 3 })
  })
  it('keeps the note and the revision of a cleared answer, and leaves it out of the findings input', async () => {
    const i = await runningInspection()
    await send(i, [answer(yes)])
    await send(i, [answer(null, { baseRev: 1, note: 'да питам собственика' })])
    expect((await stored(i))[0]).toMatchObject({ value: null, note: 'да питам собственика', rev: 2 })
    expect((await loadInspectionInput(i.inspection.id)).answers).toEqual([])
    expect((await send(i, [answer(no, { baseRev: 1 })])).results[0]!.status).toBe('conflict')
  })
  it('asks to retry what came before its room, and refuses unknown questions, kinds and foreign rooms without stopping the rest', async () => {
    const i = await runningInspection()
    const other = await runningInspection()
    const [r, foreign] = [room(), room()]
    await send(other, [op({ t: 'room.add', room: foreign })])
    const inRoom = op({ t: 'answer', scope: r.id, questionKey: 'walls', value: { t: 'choice', v: 'Добро' }, note: null, baseRev: 0, prevOpId: null })
    const { results } = await send(i, [
      inRoom, op({ t: 'room.add', room: r }),
      answer(yes, { questionKey: 'walls' }), answer(yes, { questionKey: 'rad_total' }), answer(yes, { scope: r.id }),
      answer(yes, { scope: foreign.id }), op({ t: 'room.add', room: foreign }), op({ t: 'room.rename', roomId: foreign.id, name: 'Чужда' }),
      op({ t: 'room.add', room: room('pool') }),
      { ...answer(yes), value: { t: 'check', v: 'maybe' } } as unknown as SyncOp,
      answer(yes),
    ])
    expect(results.map((x) => x.status)).toEqual(['retry', 'applied', 'refused', 'refused', 'refused', 'retry', 'refused', 'retry', 'refused', 'refused', 'applied'])
    // Not remembered as done: the same operation succeeds later.
    expect((await send(i, [inRoom])).results[0]!.status).toBe('applied')
    expect(await db.inspectionRoom.findUnique({ where: { id: foreign.id } })).toMatchObject({ name: 'Спалня 1', inspectionId: other.inspection.id })
    // An operation id of another inspection tells nothing and changes nothing.
    expect((await send(other, [{ ...answer(yes), id: inRoom.id }])).results[0]!.status).toBe('refused')
  })
  it('removes rooms softly and only the listed ones, and still stores late answers', async () => {
    const i = await runningInspection()
    const [a, b] = [room(), room('bedroom', 'Спалня 2', 1)]
    await send(i, [op({ t: 'room.add', room: a }), op({ t: 'room.add', room: b })])
    await send(i, [op({ t: 'setup', context, rooms: [a], removedRoomIds: [] })])
    expect((await bootstrapInspection(i.inspection.id, i.engineer)).rooms).toHaveLength(2)
    await send(i, [op({ t: 'room.remove', roomId: b.id }), op({ t: 'room.rename', roomId: a.id, name: 'Детска' })])
    expect((await bootstrapInspection(i.inspection.id, i.engineer)).rooms).toEqual([{ ...a, name: 'Детска' }])
    const { results } = await send(i, [op({ t: 'answer', scope: b.id, questionKey: 'walls', value: { t: 'choice', v: 'Добро' }, note: null, baseRev: 0, prevOpId: null })])
    expect(results[0]!.status).toBe('applied')
  })
  it('projects device readings into measurements and follows later edits', async () => {
    const i = await runningInspection()
    const r = room()
    const [e1, e2] = [randomUUID(), randomUUID()]
    const reading = (entries: [string, string][]) => ({
      t: 'repeater' as const,
      entries: entries.map(([id, value]) => ({ id, fields: { device: { t: 'choice' as const, v: 'Влагомер' }, value: { t: 'text' as const, v: value }, unit: { t: 'text' as const, v: '%' }, problem: { t: 'yesno' as const, v: value === '22' } } })),
    })
    const body = { t: 'answer' as const, scope: r.id, questionKey: 'reading', note: null, prevOpId: null }
    await send(i, [op({ t: 'room.add', room: r }), op({ ...body, value: reading([[e1, '12'], [e2, '18']]), baseRev: 0 })])
    await send(i, [op({ ...body, value: reading([[e2, '22']]), baseRev: 1 })])
    expect(await db.measurement.findMany({ where: { inspectionId: i.inspection.id } })).toMatchObject([{ entryId: e2, scope: r.id, device: 'Влагомер', value: '22', unit: '%', problem: true, place: null }])
    await send(i, [op({ ...body, value: null, baseRev: 2 })])
    expect(await db.measurement.count({ where: { inspectionId: i.inspection.id } })).toBe(0)
  })
  it('hands an own observation over once, with the operation id as finding id', async () => {
    const i = await runningInspection()
    const f = op({ t: 'finding.create', scope: 'general', questionKey: null, title: 'Пукнатина', observed: 'Над вратата', severity: 'yellow', photoIds: [] })
    await send(i, [f])
    await send(i, [f])
    expect(createManualFinding).toHaveBeenCalledTimes(1)
    expect(createManualFinding.mock.calls[0]![1]).toMatchObject({ id: f.id, inspectionId: i.inspection.id, title: 'Пукнатина', photoIds: [] })
    const waits = op({ t: 'finding.create', scope: 'general', questionKey: null, title: 'Теч', observed: '', severity: 'red', photoIds: [randomUUID()] })
    expect((await send(i, [waits])).results[0]).toMatchObject({ status: 'retry' })
  })
  it('only the assigned engineer gets in; everyone else sees 404', async () => {
    const i = await runningInspection()
    const strangers = [asSession(await createUser('engineer'), 'engineer'), asSession(await createUser('admin'), 'admin'), asSession(await createUser('reviewer'), 'reviewer'), { ...i.engineer, roles: ['reviewer' as const] }]
    for (const u of strangers) {
      await expect(syncInspection(i.inspection.id, u, { deviceId, ops: [answer(yes)] })).rejects.toMatchObject({ status: 404 })
      await expect(bootstrapInspection(i.inspection.id, u)).rejects.toMatchObject({ status: 404 })
    }
    await expect(bootstrapInspection('not-an-id', i.engineer)).rejects.toMatchObject({ status: 404 })
    expect(await stored(i)).toEqual([])
  })
  it('refuses writes after submission, still answers replays, and accepts again once returned', async () => {
    const i = await runningInspection()
    const before = answer(yes)
    await send(i, [before])
    await db.$transaction((tx) => transition(tx, { requestId: i.request.id, to: 'submitted', actor: i.engineer }))
    const late = answer(no, { baseRev: 1 })
    const { status, results } = await send(i, [before, late])
    expect(status).toBe('submitted')
    expect(results).toMatchObject([{ status: 'applied', rev: 1 }, { status: 'refused', code: 'locked', message: expect.stringContaining('вече е предаден') }])
    expect((await stored(i))[0]).toMatchObject({ value: yes })
    await db.request.update({ where: { id: i.request.id }, data: { status: 'returned' } })
    expect((await send(i, [late])).results).toMatchObject([{ status: 'applied', rev: 2 }])
  })
})

describe('a visit opened ahead of time', () => {
  const opened = async () => {
    const i = await scheduledRequest()
    const v = await db.checklistVersion.findFirstOrThrow({ where: { publishedAt: { not: null } } })
    const inspection = await db.inspection.create({ data: { requestId: i.request.id, engineerId: i.engineer.id, checklistVersionId: v.id, packageLevel: 'detailed', context } })
    return { ...i, inspection } as Running
  }
  const setup = (over = {}) => ({ ...op({ t: 'setup', context, rooms: [room()], removedRoomIds: [] }), ...over })
  const status = async (i: Running) => (await db.request.findUniqueOrThrow({ where: { id: i.request.id } })).status

  it('loads without starting; the confirmed setup starts it once, at the time it happened', async () => {
    const i = await opened()
    expect(await bootstrapInspection(i.inspection.id, i.engineer)).toMatchObject({ status: 'scheduled', setupConfirmed: false })
    const early = answer(yes)
    expect(await send(i, [early])).toMatchObject({ status: 'scheduled', results: [{ status: 'retry' }] })
    await db.inspection.update({ where: { id: i.inspection.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } })
    const at = new Date(Date.now() - 3 * 3600_000).toISOString()
    const s = setup({ at })
    const [a, b] = await Promise.all([send(i, [s, early]), send(i, [s, early])])
    expect(a).toMatchObject({ status: 'in_progress', results: [{ status: 'applied' }, { status: 'applied' }] })
    expect(b.results).toEqual(a.results)
    expect(await db.requestEvent.count({ where: { requestId: i.request.id, toStatus: 'in_progress' } })).toBe(1)
    await send(i, [setup()])
    const row = await db.inspection.findUniqueOrThrow({ where: { id: i.inspection.id } })
    expect([row.startedAt?.toISOString(), row.setupConfirmedAt?.toISOString()]).toEqual([at, at])
  })
  it('tells the device when the visit was cancelled, is being rearranged or went to a colleague', async () => {
    const i = await opened()
    for (const [to, text] of [['calling', 'се уговаря нов'], ['cancelled', 'Заявката е отказана']] as const) {
      await db.request.update({ where: { id: i.request.id }, data: { status: to } })
      expect(await send(i, [setup()])).toMatchObject({ status: to, results: [{ status: 'refused', code: 'locked', message: expect.stringContaining(text) }] })
      expect((await bootstrapInspection(i.inspection.id, i.engineer)).status).toBe(to)
    }
    await db.request.update({ where: { id: i.request.id }, data: { status: 'scheduled' } })
    await db.appointment.updateMany({ where: { requestId: i.request.id }, data: { engineerId: (await createUser('engineer')).id } })
    await expect(send(i, [setup()])).rejects.toMatchObject({ status: 404 })
    await expect(bootstrapInspection(i.inspection.id, i.engineer)).rejects.toMatchObject({ status: 404 })
    expect(await status(i)).toBe('scheduled')
    expect(await db.inspectionRoom.count({ where: { inspectionId: i.inspection.id } })).toBe(0)
  })
})
