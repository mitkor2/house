import 'server-only'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError, notFound } from '../errors'
import { flushMessages, notify } from '../messaging/notify'
import { erased, isErased } from '../requests/access'
import { transition, type Actor } from '../workflow/transition'

/** Marks everything up to this version as visible for the client. Never earlier than the version itself. */
const sendingTime = (createdAt: Date) => new Date(Math.max(Date.now(), createdAt.getTime()))

/** approved -> sent and the client's message, in one transaction. Returns null when there is nothing to do. */
export async function sendApproved(tx: Tx, reportId: string, actor: Actor): Promise<string[] | null> {
  const found = await tx.report.findUnique({ where: { id: reportId }, select: { inspection: { select: { requestId: true } } } })
  if (!found) throw notFound()
  const requestId = found.inspection.requestId
  await tx.$queryRaw`SELECT id FROM requests WHERE id = ${requestId}::uuid FOR UPDATE`
  const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, select: { status: true, client: { select: { email: true } } } })
  const newest = await tx.reportVersion.findFirst({ where: { reportId }, orderBy: { version: 'desc' }, select: { id: true, pdfKey: true, createdAt: true } })
  if (request.status !== 'approved' || !request.client.email || !newest?.pdfKey) return null
  await transition(tx, { requestId, to: 'sent', actor })
  await tx.report.update({ where: { id: reportId }, data: { sentAt: sendingTime(newest.createdAt) } })
  return notify(tx, { type: 'report.ready', reportVersionId: newest.id })
}

/** Sends the message once more for a report the client already has. */
export async function resendReport(reportId: string, actorId: string): Promise<void> {
  const ids = await db.$transaction(async (tx) => {
    const r = await tx.report.findUnique({
      where: { id: reportId },
      select: { sentAt: true, inspection: { select: { request: { select: { id: true, status: true, trackTokenHash: true, client: { select: { email: true } } } } } } },
    })
    if (!r) throw notFound()
    const request = r.inspection.request
    if (isErased(request)) throw erased()
    if (!r.sentAt || (request.status !== 'sent' && request.status !== 'closed')) throw new AppError(409, 'Докладът още не е изпратен.', 'not_sent')
    if (!request.client.email) throw new AppError(422, 'Клиентът няма имейл.', 'email_required')
    const v = await tx.reportVersion.findFirstOrThrow({ where: { reportId, pdfKey: { not: null }, createdAt: { lte: r.sentAt } }, orderBy: { version: 'desc' }, select: { id: true } })
    // The dedupe key stops job retries from repeating a sent message; a person asking again is not a retry.
    await tx.messageLog.updateMany({ where: { requestId: request.id, status: 'sent', dedupeKey: { startsWith: `report.ready:${v.id}` } }, data: { dedupeKey: null } })
    await audit({ actorId, action: 'report.resend', entity: 'report', entityId: reportId }, tx)
    return notify(tx, { type: 'report.ready', reportVersionId: v.id })
  })
  await flushMessages(ids)
}
