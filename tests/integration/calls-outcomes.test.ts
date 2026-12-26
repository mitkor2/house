import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallOutcome, RequestStatus } from '@/generated/prisma/client'
import type { Role } from '@/domain/workflow'
import { db } from '@/server/db'
import { cancelRequest, recordCall, resumeCalling, returnToCalling } from '@/server/requests/calls'
import { createRequest, createUser } from '../helpers/factory'

// Scheduling and messaging belong to other modules; only the contract is used here.
const h = vi.hoisted(() => ({ cancel: vi.fn(), flush: vi.fn() }))
vi.mock('@/server/scheduling/appointments', () => ({ cancelActiveAppointment: h.cancel }))
vi.mock('@/server/messaging/notify', () => ({ flushMessages: h.flush }))

let admin: { id: string; roles: Role[] }
let engineerId: string
beforeAll(async () => {
  admin = { id: (await createUser('admin')).id, roles: ['admin'] }
  engineerId = (await createUser('engineer')).id
})
beforeEach(() => {
  h.cancel.mockReset().mockImplementation(async (tx: typeof db, requestId: string) => {
    await tx.appointment.updateMany({ where: { requestId, status: 'active' }, data: { status: 'cancelled' } })
    return ['message-id']
  })
  h.flush.mockReset().mockResolvedValue(undefined)
})
afterAll(() => db.$disconnect())

const call = (requestId: string, outcome: CallOutcome, over: Partial<Parameters<typeof recordCall>[0]> = {}) =>
  recordCall({ requestId, attemptId: randomUUID(), outcome, actor: admin, ...over })
const load = (id: string) => db.request.findUniqueOrThrow({ where: { id }, include: { calls: true, events: { orderBy: { createdAt: 'asc' } }, appointments: true } })
let hour = 0
/** Puts a request straight into a state; transitions themselves are tested with the workflow. */
async function inState(status: RequestStatus, withVisit = false) {
  const r = await createRequest()
  await db.request.update({ where: { id: r.id }, data: { status } })
  if (withVisit) {
    const startsAt = new Date(Date.UTC(2031, 0, 6) + (hour += 5) * 3600_000)
    await db.appointment.create({ data: { requestId: r.id, engineerId, createdById: admin.id, startsAt, endsAt: new Date(startsAt.getTime() + 7200_000), blockedUntil: new Date(startsAt.getTime() + 9900_000) } })
  }
  return r.id
}

describe('call outcomes', () => {
  it('„Говорихме“ moves a new request to calling and keeps the note', async () => {
    const { id } = await createRequest()
    await call(id, 'talked', { note: '  ще мисли ' })
    const r = await load(id)
    expect(r.status).toBe('calling')
    expect(r.calls).toMatchObject([{ outcome: 'talked', note: 'ще мисли', actorId: admin.id }])
    expect(r.events.map((e) => [e.fromStatus, e.toStatus])).toEqual([['new', 'calling']])
  })
  it('asks for a decision after the third unanswered call, not earlier', async () => {
    const { id } = await createRequest()
    await call(id, 'no_answer')
    expect(await call(id, 'no_answer')).toEqual({ noAnswerCount: 2, needsDecision: false })
    expect(await load(id)).toMatchObject({ status: 'no_answer', needsDecision: false })
    expect(await call(id, 'no_answer')).toEqual({ noAnswerCount: 3, needsDecision: true })
    const r = await load(id)
    expect(r).toMatchObject({ status: 'no_answer', noAnswerCount: 3, needsDecision: true })
    expect(r.calls).toHaveLength(3)
  })
  it('a conversation returns the request to calling and starts the count again', async () => {
    const { id } = await createRequest()
    for (let i = 0; i < 3; i++) await call(id, 'no_answer')
    await call(id, 'talked')
    expect(await load(id)).toMatchObject({ status: 'calling', noAnswerCount: 0, needsDecision: false })
  })
  it('an admin can decide to keep calling', async () => {
    const { id } = await createRequest()
    for (let i = 0; i < 3; i++) await call(id, 'no_answer')
    await resumeCalling({ requestId: id, actor: admin })
    expect(await load(id)).toMatchObject({ status: 'no_answer', noAnswerCount: 0, needsDecision: false })
  })
  it('„Да звънна по-късно“ stores a future time and the next attempt clears it', async () => {
    const { id } = await createRequest()
    const at = new Date(Date.now() + 3600_000)
    await expect(call(id, 'call_later')).rejects.toMatchObject({ code: 'callback_invalid' })
    await expect(call(id, 'call_later', { callbackAt: new Date(Date.now() - 1000) })).rejects.toMatchObject({ code: 'callback_invalid' })
    expect((await load(id)).calls).toHaveLength(0)
    await call(id, 'call_later', { callbackAt: at })
    expect(await load(id)).toMatchObject({ status: 'calling', callAt: at, calls: [{ callbackAt: at }] })
    await call(id, 'no_answer')
    expect(await load(id)).toMatchObject({ status: 'no_answer', callAt: null })
  })
  it('„Отказва се“ needs a reason, cancels and frees the hour', async () => {
    const id = await inState('scheduled', true)
    await expect(call(id, 'declined', { note: ' ' })).rejects.toMatchObject({ code: 'note_required' })
    await call(id, 'declined', { note: 'Цената' })
    const r = await load(id)
    expect(r).toMatchObject({ status: 'cancelled', cancelReason: 'Цената', calls: [{ outcome: 'declined' }], appointments: [{ status: 'cancelled' }] })
    expect(h.flush).toHaveBeenCalledWith(['message-id'])
    await expect(call(id, 'talked')).rejects.toMatchObject({ status: 409 })
  })
  it('calls about a booked visit are recorded and do not move the request', async () => {
    const id = await inState('scheduled', true)
    for (let i = 0; i < 4; i++) await call(id, 'no_answer')
    await call(id, 'talked')
    expect(await load(id)).toMatchObject({ status: 'scheduled', needsDecision: false, noAnswerCount: 0, calls: { length: 5 } })
  })
  it('keeps every attempt when people call at the same time', async () => {
    const { id } = await createRequest()
    const other = { id: (await createUser('admin')).id, roles: ['admin'] as Role[] }
    await Promise.all([call(id, 'no_answer'), call(id, 'no_answer', { actor: other }), call(id, 'no_answer'), call(id, 'no_answer', { actor: other })])
    const r = await load(id)
    expect(r.calls).toHaveLength(4)
    expect(r).toMatchObject({ status: 'no_answer', noAnswerCount: 4, needsDecision: true })
    expect(r.events).toHaveLength(2)
  })
  it('writes a repeated tap once, also in parallel', async () => {
    const { id } = await createRequest()
    const attemptId = randomUUID()
    await Promise.all([1, 2, 3].map(() => call(id, 'no_answer', { attemptId })))
    expect(await load(id)).toMatchObject({ noAnswerCount: 1, calls: { length: 1 } })
    const another = await createRequest()
    await expect(call(another.id, 'no_answer', { attemptId })).rejects.toMatchObject({ status: 409 })
  })
})

describe('cancel', () => {
  it('works from every state before approval, with a reason only', async () => {
    for (const s of ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned'] as const) {
      const id = await inState(s)
      await expect(cancelRequest({ requestId: id, reason: '  ', actor: admin })).rejects.toMatchObject({ code: 'note_required' })
      await cancelRequest({ requestId: id, reason: 'Продаден имот', actor: admin })
      expect(await load(id), s).toMatchObject({ status: 'cancelled', cancelReason: 'Продаден имот', events: [{ fromStatus: s, note: 'Продаден имот' }] })
    }
    expect(h.cancel).not.toHaveBeenCalled()
    for (const s of ['approved', 'sent', 'closed', 'cancelled'] as const)
      await expect(cancelRequest({ requestId: await inState(s), reason: 'x', actor: admin }), s).rejects.toMatchObject({ status: 409 })
  })
  it('changes nothing when the hour cannot be freed', async () => {
    const id = await inState('scheduled', true)
    h.cancel.mockRejectedValueOnce(new Error('boom'))
    await expect(cancelRequest({ requestId: id, reason: 'x', actor: admin })).rejects.toThrow('boom')
    expect(await load(id)).toMatchObject({ status: 'scheduled', events: [], appointments: [{ status: 'active' }] })
    expect(h.flush).not.toHaveBeenCalled()
  })
  it('stays cancelled when the queue is down after commit', async () => {
    const id = await inState('scheduled', true)
    h.flush.mockRejectedValueOnce(new Error('queue down'))
    await cancelRequest({ requestId: id, reason: 'x', actor: admin })
    expect((await load(id)).status).toBe('cancelled')
  })
  it('gives the hour back and returns the request for a call', async () => {
    const id = await inState('scheduled', true)
    await returnToCalling({ requestId: id, reason: 'Иска друг ден', actor: admin })
    expect(await load(id)).toMatchObject({ status: 'calling', appointments: [{ status: 'cancelled' }] })
  })
})
