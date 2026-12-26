import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/server/db'
import { busySlots, cancelActiveAppointment, confirmAppointment } from '@/server/scheduling/appointments'
import { remindTomorrow } from '@/server/scheduling/remind'
import { setSetting } from '@/server/settings'
import { transition } from '@/server/workflow/transition'
import { createUser } from '../helpers/factory'
import { hour, inspectionFor, reportFor, requestReady, sessionFor } from '../helpers/visits'

const enqueue = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => {}))
vi.mock('@/server/queue', () => ({ enqueue }))
beforeEach(() => enqueue.mockClear())
afterAll(() => db.$disconnect())
const code = (c: string) => expect.objectContaining({ code: c })

describe('confirmAppointment', () => {
  it('books calling -> scheduled with duration, travel, fee snapshot and messages', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const r = await requestReady()
    await db.request.update({ where: { id: r.id }, data: { callAt: new Date(), needsDecision: true } })
    const { appointmentId } = await confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('10:00'), actor: admin })
    const a = await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })
    expect(a.endsAt).toEqual(hour('12:00'))
    expect(a.blockedUntil).toEqual(hour('12:45'))
    expect(a.sequence).toBe(0)
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { events: true, messages: true } })
    expect(after).toMatchObject({ status: 'scheduled', callAt: null, needsDecision: false })
    expect(after.engineerFeeCents).toBe(7777)
    expect(after.events.map((x) => [x.fromStatus, x.toStatus])).toEqual([['calling', 'scheduled']])
    expect(after.messages.map((m) => m.template).sort()).toEqual(['client.appointment_confirmed', 'engineer.appointment_confirmed'])
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(await busySlots(hour('12:30'), hour('13:00'))).toEqual(expect.arrayContaining([expect.objectContaining({ appointmentId, requestNumber: r.number, district: 'Лозенец' })]))
  })
  it('refuses an overlap in parallel and because of travel time, and accepts the first free hour', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const rs = await Promise.all(Array.from({ length: 6 }, () => requestReady()))
    const results = await Promise.allSettled(rs.map((r) => confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('10:00'), actor: admin })))
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    for (const x of results) if (x.status === 'rejected') expect(x.reason).toMatchObject({ status: 409, code: 'slot_taken' })
    const left = rs.filter((_, i) => results[i]!.status === 'rejected')
    const book = (startsAt: Date, i = 0) => confirmAppointment({ requestId: left[i]!.id, engineerId: e.id, startsAt, actor: admin })
    await expect(book(hour('12:30'))).rejects.toEqual(code('slot_taken')) // still travelling
    // Nothing of a refused booking stays behind.
    expect(await db.request.findUniqueOrThrow({ where: { id: left[0]!.id }, include: { appointments: true, messages: true } })).toMatchObject({ status: 'calling', appointments: [], messages: [] })
    await book(hour('12:45'))
    await confirmAppointment({ requestId: left[1]!.id, engineerId: (await createUser('engineer')).id, startsAt: hour('10:00'), actor: admin })
  })
  it('one request booked twice in parallel ends with one active visit', async () => {
    const admin = await sessionFor('admin')
    const [a, b] = [await createUser('engineer'), await createUser('engineer')]
    const r = await requestReady()
    await Promise.allSettled([a, b].map((e) => confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('15:00'), actor: admin })))
    expect(await db.appointment.count({ where: { requestId: r.id, status: 'active' } })).toBe(1)
  })
  it('refuses wrong engineers, the past, other roles and hours outside working time without the flag', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const r = await requestReady()
    const go = (o: object) => confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('10:00'), actor: admin, ...o })
    await expect(go({ engineerId: (await createUser('reviewer')).id })).rejects.toEqual(code('bad_engineer'))
    const off = await createUser('engineer')
    await db.user.update({ where: { id: off.id }, data: { active: false } })
    await expect(go({ engineerId: off.id })).rejects.toEqual(code('bad_engineer'))
    await expect(go({ startsAt: new Date(Date.now() - 1000) })).rejects.toEqual(code('in_past'))
    await expect(go({ actor: await sessionFor('engineer') })).rejects.toMatchObject({ status: 403 })
    await expect(go({ startsAt: hour('18:00') })).rejects.toEqual(code('outside_hours'))
    await expect(go({ startsAt: hour('10:00', '2031-01-05') })).rejects.toEqual(code('outside_hours')) // Sunday
    await go({ startsAt: hour('18:00'), allowOutsideHours: true })
  })
  it('goes through calling when the request is still new', async () => {
    const r = await requestReady({ status: 'new' })
    await confirmAppointment({ requestId: r.id, engineerId: (await createUser('engineer')).id, startsAt: hour('10:00'), actor: await sessionFor('admin') })
    const ev = await db.requestEvent.findMany({ where: { requestId: r.id }, orderBy: { createdAt: 'asc' } })
    expect(ev.map((x) => x.toStatus)).toEqual(['calling', 'scheduled'])
  })
  it('moves: history, sequence, reminder reset, new engineer everywhere', async () => {
    const admin = await sessionFor('admin')
    const [e1, e2] = [await createUser('engineer'), await createUser('engineer', 'reviewer')]
    const r = await requestReady()
    const first = await confirmAppointment({ requestId: r.id, engineerId: e1.id, startsAt: hour('10:00'), actor: admin })
    await db.appointment.update({ where: { id: first.appointmentId }, data: { reminderSentAt: new Date() } })
    await inspectionFor(r.id, e1.id, { reviewerId: e2.id })
    // Overlaps its own old hour: allowed.
    const second = await confirmAppointment({ requestId: r.id, engineerId: e1.id, startsAt: hour('11:00'), actor: admin, note: 'Клиентът закъснява' })
    const third = await confirmAppointment({ requestId: r.id, engineerId: e2.id, startsAt: hour('11:00'), actor: admin })
    const rows = await db.appointment.findMany({ where: { requestId: r.id }, orderBy: { sequence: 'asc' } })
    expect(rows.map((x) => [x.id, x.status, x.sequence])).toEqual([[first.appointmentId, 'moved', 0], [second.appointmentId, 'moved', 1], [third.appointmentId, 'active', 2]])
    expect(rows[1]!.reminderSentAt).toBeNull()
    expect(await db.inspection.findUnique({ where: { requestId: r.id } })).toMatchObject({ engineerId: e2.id, reviewerId: null })
    const events = await db.requestEvent.findMany({ where: { requestId: r.id, fromStatus: 'scheduled' }, orderBy: { createdAt: 'asc' } })
    expect(events[0]!.note).toBe('Преместен от 07.01.2031, 10:00. Клиентът закъснява')
    const mail = await db.messageLog.findMany({ where: { requestId: r.id }, orderBy: { createdAt: 'asc' } })
    const to = (email: string) => mail.filter((m) => m.recipient === email).map((m) => m.template)
    expect(to(e1.email).sort()).toEqual(['engineer.appointment_cancelled', 'engineer.appointment_confirmed', 'engineer.appointment_moved'])
    expect(to(e2.email)).toEqual(['engineer.appointment_confirmed'])
    expect(mail.find((m) => m.template === 'client.appointment_moved')!.body).toContain('Предишният час беше 07.01.2031 в 10:00')
    await expect(confirmAppointment({ requestId: r.id, engineerId: e2.id, startsAt: hour('11:00'), actor: admin })).rejects.toEqual(code('same_slot'))
    await db.inspection.update({ where: { requestId: r.id }, data: { startedAt: new Date() } })
    await expect(confirmAppointment({ requestId: r.id, engineerId: e2.id, startsAt: hour('15:00'), actor: admin })).rejects.toEqual(code('already_started'))
  })
  it('gives the same hour the length of a package chosen later, without calling it a move', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const [r, next] = [await requestReady(), await requestReady()]
    const book = (requestId: string, time: string) => confirmAppointment({ requestId, engineerId: e.id, startsAt: hour(time), actor: admin })
    const first = await book(r.id, '10:00')
    const reminderSentAt = new Date()
    await db.appointment.update({ where: { id: first.appointmentId }, data: { reminderSentAt } })
    const full = await db.package.create({ data: { level: 'full', name: 'Цялостна', audience: '-', durationLabel: '-', durationMin: 180, includes: [], sortOrder: 3 } })
    await db.request.update({ where: { id: r.id }, data: { packageId: full.id } })
    await db.messageLog.deleteMany({ where: { requestId: r.id } })
    const second = await book(r.id, '10:00')
    expect(await db.appointment.findUnique({ where: { id: second.appointmentId } })).toMatchObject({ endsAt: hour('13:00'), blockedUntil: hour('13:45'), sequence: 1, reminderSentAt })
    expect((await db.messageLog.findMany({ where: { requestId: r.id } })).map((m) => m.template).sort()).toEqual(['client.appointment_confirmed', 'engineer.appointment_confirmed'])
    await expect(book(r.id, '10:00')).rejects.toEqual(code('same_slot'))
    await expect(book(next.id, '13:00')).rejects.toEqual(code('slot_taken'))
  })
  it('cancels, frees the hour and continues the sequence when booked again', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const r = await requestReady()
    const book = (requestId: string) => confirmAppointment({ requestId, engineerId: e.id, startsAt: hour('10:00'), actor: admin })
    const { appointmentId } = await book(r.id)
    const ids = await db.$transaction(async (tx) => {
      await transition(tx, { requestId: r.id, to: 'calling', actor: admin, note: 'Нов час' })
      return cancelActiveAppointment(tx, r.id)
    })
    expect(ids).toHaveLength(2)
    expect(await db.$transaction((tx) => cancelActiveAppointment(tx, r.id))).toEqual([])
    expect(await db.appointment.findUnique({ where: { id: appointmentId } })).toMatchObject({ status: 'cancelled', sequence: 1 })
    const again = await book(r.id)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: again.appointmentId } })).sequence).toBe(2)
  })
  it('uses the travel setting', async () => {
    const admin = await sessionFor('admin')
    await setSetting('travelMinutes', 0)
    try {
      const e = await createUser('engineer')
      for (const t of ['09:00', '11:00', '13:00']) await confirmAppointment({ requestId: (await requestReady()).id, engineerId: e.id, startsAt: hour(t), actor: admin })
    } finally { await setSetting('travelMinutes', 45) }
  })
})

describe('reminders', () => {
  const reminders = (requestId: string) => db.messageLog.count({ where: { requestId, template: { startsWith: 'client.appointment_reminder' } } })
  it('go out once, only the Sofia day before, only in decent hours', async () => {
    const admin = await sessionFor('admin')
    const book = async (at: Date) => {
      const r = await requestReady()
      await confirmAppointment({ requestId: r.id, engineerId: (await createUser('engineer')).id, startsAt: at, actor: admin, allowOutsideHours: true })
      return r.id
    }
    // Spring clock change: Sunday 2031-03-30 has 23 hours; 00:30 and 23:30 both belong to it.
    const [early, late, next] = [await book(hour('00:30', '2031-03-30')), await book(hour('21:30', '2031-03-30')), await book(hour('00:15', '2031-03-31'))]
    await remindTomorrow(hour('07:05', '2031-03-29'))
    expect(await reminders(early)).toBe(0)
    await Promise.all([1, 2, 3].map(() => remindTomorrow(hour('10:05', '2031-03-29'))))
    await remindTomorrow(hour('11:05', '2031-03-29'))
    expect([await reminders(early), await reminders(late), await reminders(next)]).toEqual([1, 1, 0])
    await remindTomorrow(hour('20:05', '2031-03-30'))
    expect(await reminders(next)).toBe(1)
  })
  it('a moved visit is reminded again for its new day', async () => {
    const admin = await sessionFor('admin')
    const e = await createUser('engineer')
    const r = await requestReady({ email: null })
    await confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('10:00', '2031-10-25'), actor: admin })
    await remindTomorrow(hour('10:05', '2031-10-24'))
    await confirmAppointment({ requestId: r.id, engineerId: e.id, startsAt: hour('10:00', '2031-10-27'), actor: admin })
    await remindTomorrow(hour('10:05', '2031-10-25'))
    expect(await reminders(r.id)).toBe(1)
    await remindTomorrow(hour('10:05', '2031-10-26')) // the 25-hour day
    expect(await reminders(r.id)).toBe(2)
  })
  it('re-enqueues lost messages and missing PDFs', async () => {
    const old = new Date(Date.now() - 3600_000)
    const m = await db.messageLog.create({ data: { channel: 'sms', template: 'x', recipient: 'x', body: 'x', createdAt: old } })
    const fresh = await db.messageLog.create({ data: { channel: 'sms', template: 'x', recipient: 'x', body: 'x' } })
    const e = await createUser('engineer')
    const { report } = await reportFor((await inspectionFor((await requestReady()).id, e.id)).id, e.id)
    const v = await db.reportVersion.create({ data: { reportId: report.id, version: 2, snapshot: {}, snapshotSha: 'x', approvedById: e.id, createdAt: old } })
    enqueue.mockClear()
    await remindTomorrow()
    expect(enqueue).toHaveBeenCalledWith('message.send', { messageId: m.id }, expect.anything())
    expect(enqueue).not.toHaveBeenCalledWith('message.send', { messageId: fresh.id }, expect.anything())
    expect(enqueue).toHaveBeenCalledWith('report.pdf', { reportVersionId: v.id }, expect.anything())
  })
})
