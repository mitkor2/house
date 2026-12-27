import 'server-only'
import { isWithinWorkingHours, visitEnd } from '@/domain/schedule'
import { formatDateTime } from '@/domain/time'
import type { SessionUser } from '../auth/session'
import { audit } from '../audit'
import { db, violates, type Tx } from '../db'
import { AppError, forbidden, notFound } from '../errors'
import { flushMessages, notify } from '../messaging/notify'
import { getSetting } from '../settings'
import { transition } from '../workflow/transition'

export type BusySlot = { appointmentId: string; engineerId: string; startsAt: Date; endsAt: Date; blockedUntil: Date; requestNumber: string; district: string | null }

const slotTaken = () => new AppError(409, 'Инженерът вече има оглед по това време (с включено време за път). Изберете друг час.', 'slot_taken')

/** Slot length for a request; an undecided package is planned like the main one. */
export async function visitDuration(packageMin: number | null | undefined, tx: Tx = db): Promise<number> {
  return packageMin ?? (await tx.package.findUniqueOrThrow({ where: { level: 'detailed' }, select: { durationMin: true } })).durationMin
}

/**
 * Books or moves the visit: conflict -> AppError 409 "slot_taken". Books: calling -> scheduled (new/no_answer pass
 * through calling first). Moves: keeps the old row as 'moved', bumps sequence. Notifies.
 * Outside working hours -> 409 "outside_hours" unless allowOutsideHours.
 */
export async function confirmAppointment(a: {
  requestId: string; engineerId: string; startsAt: Date; actor: SessionUser; note?: string; allowOutsideHours?: boolean
}): Promise<{ appointmentId: string }> {
  if (!a.actor.roles.includes('admin')) throw forbidden()
  if (Number.isNaN(a.startsAt.getTime())) throw new AppError(422, 'Изберете ден и час.', 'invalid')
  if (a.startsAt <= new Date()) throw new AppError(422, 'Този час вече е минал.', 'in_past')
  try {
    const { messages, appointmentId } = await db.$transaction((tx) => book(tx, a), { timeout: 15_000, maxWait: 10_000 })
    await flushMessages(messages)
    return { appointmentId }
  } catch (e) {
    if (violates(e, 'appointments_no_overlap')) throw slotTaken()
    if (violates(e, 'appointments_one_active_per_request')) throw new AppError(409, 'Часът на тази заявка току-що беше променен. Опреснете страницата.', 'conflict')
    throw e
  }
}

async function book(tx: Tx, a: Parameters<typeof confirmAppointment>[0]) {
  const locked = await tx.$queryRaw<unknown[]>`SELECT 1 FROM requests WHERE id = ${a.requestId}::uuid FOR UPDATE`
  if (!locked.length) throw notFound()
  // Bookings of one engineer are serialised, so the exclusion constraint cannot deadlock.
  await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${a.engineerId}::uuid FOR NO KEY UPDATE`
  const engineer = await tx.user.findFirst({ where: { id: a.engineerId, active: true, roles: { some: { role: 'engineer' } } }, select: { id: true, feeCents: true } })
  if (!engineer) throw new AppError(422, 'Изберете активен инженер.', 'bad_engineer')
  const request = await tx.request.findUniqueOrThrow({
    where: { id: a.requestId },
    select: {
      status: true, engineerFeeCents: true, package: { select: { durationMin: true } }, property: { select: { type: true, city: true } },
      inspection: { select: { id: true, startedAt: true, engineerId: true, reviewerId: true } },
      appointments: { orderBy: { sequence: 'desc' }, select: { id: true, status: true, sequence: true, engineerId: true, startsAt: true, endsAt: true, reminderSentAt: true } },
    },
  })
  const current = request.appointments.find((x) => x.status === 'active')
  const moving = request.status === 'scheduled'
  if (request.inspection?.startedAt) throw new AppError(409, 'Огледът вече е започнал и часът не може да се мести.', 'already_started')
  if (!moving && !['new', 'calling', 'no_answer'].includes(request.status)) throw new AppError(409, 'В това състояние на заявката час не може да се потвърди или премести.', 'not_allowed')

  if (!request.property.type || !request.property.city) throw new AppError(422, 'Попълнете населеното място и вида на имота. После запазете час.', 'no_property')

  const travel = await getSetting('travelMinutes', tx)
  const hours = await getSetting('workingHours', tx)
  const duration = await visitDuration(request.package?.durationMin, tx)
  const endsAt = visitEnd(a.startsAt, duration)
  const blockedUntil = visitEnd(endsAt, travel)
  // The same hour is booked again only to give it the length of a package chosen later.
  const sameHour = current?.engineerId === engineer.id && current.startsAt.getTime() === a.startsAt.getTime()
  if (sameHour && current.endsAt.getTime() === endsAt.getTime()) throw new AppError(409, 'Това е сегашният час на огледа.', 'same_slot')
  if (!a.allowOutsideHours && !isWithinWorkingHours(a.startsAt, endsAt, hours)) throw new AppError(409, `Огледът излиза извън работното време (${hours.from} до ${hours.to}).`, 'outside_hours')
  const clash = await tx.appointment.findFirst({
    where: { engineerId: engineer.id, status: 'active', requestId: { not: a.requestId }, startsAt: { lt: blockedUntil }, blockedUntil: { gt: a.startsAt } }, select: { id: true },
  })
  if (clash) throw slotTaken()

  if (current) await tx.appointment.update({ where: { id: current.id }, data: { status: 'moved' } })
  const appointment = await tx.appointment.create({
    data: {
      requestId: a.requestId, engineerId: engineer.id, startsAt: a.startsAt, endsAt, blockedUntil,
      sequence: request.appointments.length ? request.appointments[0]!.sequence + 1 : 0, createdById: a.actor.id,
      reminderSentAt: sameHour ? current.reminderSentAt : null,
    },
  })
  const note = a.note?.trim() || null
  // Fee snapshot follows the engineer; an amount an admin already agreed stays while the engineer is the same.
  const previousEngineerId = request.appointments[0]?.engineerId
  if (request.engineerFeeCents === null || (previousEngineerId && previousEngineerId !== engineer.id))
    await tx.request.update({ where: { id: a.requestId }, data: { engineerFeeCents: engineer.feeCents } })
  if (request.inspection && request.inspection.engineerId !== engineer.id)
    await tx.inspection.update({ where: { id: request.inspection.id }, data: { engineerId: engineer.id, ...(request.inspection.reviewerId === engineer.id ? { reviewerId: null } : {}) } })

  if (moving) {
    await tx.requestEvent.create({
      data: { requestId: a.requestId, actorId: a.actor.id, fromStatus: 'scheduled', toStatus: 'scheduled', note: [current && (sameHour ? `Нова продължителност: ${duration} мин.` : `Преместен от ${formatDateTime(current.startsAt)}.`), note].filter(Boolean).join(' ') || null },
    })
  } else {
    if (request.status !== 'calling') await transition(tx, { requestId: a.requestId, to: 'calling', actor: a.actor })
    // The booking settles any pending callback, so the request leaves the call lists.
    await transition(tx, { requestId: a.requestId, to: 'scheduled', actor: a.actor, note, data: { callAt: null, needsDecision: false } })
  }
  await audit({ actorId: a.actor.id, action: current ? 'appointment.moved' : 'appointment.confirmed', entity: 'appointment', entityId: appointment.id, details: { requestId: a.requestId, engineerId: engineer.id, ...(current ? { previousId: current.id } : {}) } }, tx)
  const messages = await notify(tx, current && !sameHour
    ? { type: 'appointment.moved', appointmentId: appointment.id, previousStartsAt: current.startsAt.toISOString() }
    : { type: 'appointment.confirmed', appointmentId: appointment.id })
  return { appointmentId: appointment.id, messages }
}

/** Use when a scheduled request is cancelled or goes back to calling. Same transaction as transition(). Returns message ids. */
export async function cancelActiveAppointment(tx: Tx, requestId: string): Promise<string[]> {
  const active = await tx.appointment.findFirst({ where: { requestId, status: 'active' }, select: { id: true, startsAt: true } })
  if (!active) return []
  // The bumped SEQUENCE makes calendars accept the cancellation.
  const { count } = await tx.appointment.updateMany({ where: { id: active.id, status: 'active' }, data: { status: 'cancelled', sequence: { increment: 1 } } })
  // Nobody needs to hear that a visit from the past will not take place.
  return count && active.startsAt > new Date() ? notify(tx, { type: 'appointment.cancelled', appointmentId: active.id }) : []
}

export async function busySlots(from: Date, to: Date): Promise<BusySlot[]> {
  const rows = await db.appointment.findMany({
    where: { status: 'active', startsAt: { lt: to }, blockedUntil: { gt: from } },
    orderBy: { startsAt: 'asc' },
    select: { id: true, engineerId: true, startsAt: true, endsAt: true, blockedUntil: true, request: { select: { number: true, property: { select: { district: true } } } } },
  })
  return rows.map(({ id, request, ...r }) => ({ appointmentId: id, ...r, requestNumber: request.number, district: request.property.district }))
}
