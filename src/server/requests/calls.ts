import 'server-only'
import type { CallOutcome } from '@/generated/prisma/client'
import { BEFORE_APPROVAL, NO_ANSWER_LIMIT, TO_CALL } from '@/domain/requests'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { log } from '../log'
import { flushMessages } from '../messaging/notify'
import { cancelActiveAppointment } from '../scheduling/appointments'
import { transition } from '../workflow/transition'
import { assertAdmin, lockRequest, type Actor } from './access'

const MAX_CALLBACK_MS = 90 * 24 * 3600_000

/**
 * Writes one attempt and moves the request accordingly. The row lock makes parallel callers queue up, so every
 * attempt counts; `attemptId` comes from the screen, so a double tap or a retry is written once.
 */
export async function recordCall(a: {
  requestId: string; attemptId: string; outcome: CallOutcome; callbackAt?: Date | null; note?: string | null; actor: Actor
}): Promise<{ noAnswerCount: number; needsDecision: boolean }> {
  assertAdmin(a.actor)
  const note = a.note?.trim() || null
  const { messages, ...result } = await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    const r = await tx.request.findUniqueOrThrow({ where: { id: a.requestId }, select: { status: true, noAnswerCount: true, needsDecision: true } })
    const done = await tx.callAttempt.findUnique({ where: { id: a.attemptId }, select: { requestId: true } })
    if (done) {
      if (done.requestId !== a.requestId) throw new AppError(409, 'Обновете страницата и опитайте отново.')
      return { noAnswerCount: r.noAnswerCount, needsDecision: r.needsDecision, messages: [] }
    }
    if (!BEFORE_APPROVAL.includes(r.status)) throw new AppError(409, 'По тази заявка вече не се записват обаждания.', 'not_allowed')
    if (a.outcome === 'declined' && !note) throw new AppError(422, 'Напишете причина.', 'note_required')
    const callbackAt = a.outcome === 'call_later' ? a.callbackAt ?? null : null
    if (a.outcome === 'call_later') {
      const inMs = callbackAt ? callbackAt.getTime() - Date.now() : NaN
      if (!(inMs > 0)) throw new AppError(422, 'Изберете час, който още не е минал.', 'callback_invalid')
      if (inMs > MAX_CALLBACK_MS) throw new AppError(422, 'Изберете дата в следващите 3 месеца.', 'callback_invalid')
    }

    await tx.callAttempt.create({ data: { id: a.attemptId, requestId: a.requestId, actorId: a.actor.id, outcome: a.outcome, callbackAt, note } })
    if (a.outcome === 'declined') return { noAnswerCount: r.noAnswerCount, needsDecision: false, messages: await cancelInTx(tx, a.requestId, note!, a.actor) }

    const toCall = TO_CALL.includes(r.status)
    const noAnswer = a.outcome === 'no_answer'
    // A conversation starts the count again; agreeing on a later call keeps it but settles the open decision.
    const noAnswerCount = a.outcome === 'talked' ? 0 : r.noAnswerCount + (noAnswer && toCall ? 1 : 0)
    const needsDecision = noAnswer ? r.needsDecision || (toCall && noAnswerCount >= NO_ANSWER_LIMIT) : false
    const data = { noAnswerCount, needsDecision, callAt: callbackAt }

    // Calls about a visit that is already booked are recorded without moving the request.
    let status = r.status
    if (status === 'new' || (status === 'no_answer' && !noAnswer)) {
      await transition(tx, { requestId: a.requestId, to: 'calling', actor: a.actor })
      status = 'calling'
    }
    if (noAnswer && status === 'calling') await transition(tx, { requestId: a.requestId, to: 'no_answer', actor: a.actor, data })
    else await tx.request.update({ where: { id: a.requestId }, data, select: { id: true } })
    return { noAnswerCount, needsDecision, messages: [] }
  })
  await flush(messages)
  return result
}

/** Allowed from every state before approval; frees the engineer's hour in the same transaction. */
export async function cancelRequest(a: { requestId: string; reason: string; actor: Actor }) {
  assertAdmin(a.actor)
  await flush(await db.$transaction((tx) => cancelInTx(tx, a.requestId, a.reason, a.actor)))
}

/** The agreed hour falls through but the client still wants a visit. */
export async function returnToCalling(a: { requestId: string; reason: string; actor: Actor }) {
  assertAdmin(a.actor)
  await flush(await db.$transaction(async (tx) => {
    await transition(tx, { requestId: a.requestId, to: 'calling', actor: a.actor, note: a.reason, data: { noAnswerCount: 0, needsDecision: false, callAt: null } })
    return releaseVisit(tx, a.requestId)
  }))
}

async function cancelInTx(tx: Tx, requestId: string, reason: string, actor: Actor) {
  const cancelReason = reason.trim()
  await transition(tx, { requestId, to: 'cancelled', actor, note: cancelReason, data: { cancelReason, needsDecision: false, callAt: null } })
  return releaseVisit(tx, requestId)
}
async function releaseVisit(tx: Tx, requestId: string) {
  return (await tx.appointment.count({ where: { requestId, status: 'active' } })) ? cancelActiveAppointment(tx, requestId) : []
}
/** The change is already committed; the hourly job re-sends messages whose enqueue failed. */
async function flush(ids: string[]) {
  if (ids.length) await flushMessages(ids).catch((err) => log.error({ err }, 'enqueue after commit failed'))
}

/** An admin looked at the case and keeps trying: it leaves „За решение“ and the count starts again. */
export async function resumeCalling(a: { requestId: string; actor: Actor }) {
  assertAdmin(a.actor)
  await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    const r = await tx.request.findUniqueOrThrow({ where: { id: a.requestId }, select: { needsDecision: true } })
    if (!r.needsDecision) return
    await tx.request.update({ where: { id: a.requestId }, data: { needsDecision: false, noAnswerCount: 0 }, select: { id: true } })
    await audit({ actorId: a.actor.id, action: 'request.keep_calling', entity: 'request', entityId: a.requestId }, tx)
  })
}

/** The client has the report and nothing is pending. */
export async function closeRequest(a: { requestId: string; actor: Actor }) {
  assertAdmin(a.actor)
  await db.$transaction((tx) => transition(tx, { requestId: a.requestId, to: 'closed', actor: a.actor }))
}
