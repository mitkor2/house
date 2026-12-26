import 'server-only'
import { DateTime } from 'luxon'
import { sofiaDay, toSofia } from '@/domain/time'
import { db } from '../db'
import { log } from '../log'
import { flushMessages, notify } from '../messaging/notify'
import { enqueue } from '../queue'

/** Nobody gets a text message at night: reminders leave between 9:00 and 21:00 Sofia time. */
const FROM_HOUR = 9
const TO_HOUR = 21
const STALE_MS = 10 * 60_000

/** Hourly job: reminders for tomorrow's visits (Sofia calendar), exactly once; re-enqueues work whose job was lost. */
export async function remindTomorrow(now: Date = new Date()): Promise<void> {
  const local = toSofia(now)
  let failed = 0
  if (local.hour >= FROM_HOUR && local.hour < TO_HOUR) {
    const { start, end } = sofiaDay((local.plus({ days: 1 }) as DateTime<true>).toISODate())
    const due = await db.appointment.findMany({
      where: { status: 'active', reminderSentAt: null, startsAt: { gte: start, lt: end }, request: { status: 'scheduled' } }, select: { id: true },
    })
    for (const { id } of due) {
      try {
        const ids = await db.$transaction(async (tx) => {
          // The conditional update is the claim: a parallel run waits here and then finds nothing.
          const { count } = await tx.appointment.updateMany({ where: { id, status: 'active', reminderSentAt: null }, data: { reminderSentAt: now } })
          return count ? notify(tx, { type: 'appointment.reminder', appointmentId: id }) : []
        })
        await flushMessages(ids)
      } catch (e) {
        failed++
        log.error({ err: e, appointmentId: id }, 'reminder failed')
      }
    }
  }
  const stale = new Date(now.getTime() - STALE_MS)
  const queued = await db.messageLog.findMany({ where: { status: 'queued', createdAt: { lt: stale } }, orderBy: { createdAt: 'asc' }, take: 500, select: { id: true } })
  await flushMessages(queued.map((m) => m.id))
  const noPdf = await db.reportVersion.findMany({ where: { pdfKey: null, createdAt: { lt: stale } }, take: 100, select: { id: true } })
  for (const { id } of noPdf) await enqueue('report.pdf', { reportVersionId: id }, { singletonKey: id })
  if (failed) throw new Error('some reminders failed')
}
