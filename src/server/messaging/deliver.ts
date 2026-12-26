import 'server-only'
import { createReportLink } from '../report/links'
import { trackToken } from '../crypto'
import { db, type Tx } from '../db'
import { siteLink } from '../addresses'
import { env } from '../env'
import { log } from '../log'
import { buildIcs } from './ics'
import { emailHtml } from './layout'
import { visitAddress } from './notify'
import { mailer, smsSender, type Mail } from './providers'
import { LINK_MARK } from './templates'

/** The message no longer makes sense (moved visit, withdrawn report). Final: retrying cannot help. */
class Obsolete extends Error {}

/**
 * Job 'message.send'. The row stays locked while sending, so parallel or repeated jobs send once, and a link minted for
 * a failed attempt is rolled back. Throws on a provider failure so the queue retries.
 */
export async function deliverMessage(messageId: string): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM message_log WHERE id = ${messageId}::uuid FOR UPDATE SKIP LOCKED`
      if (!locked || locked.status === 'sent') return
      const m = await tx.messageLog.findUniqueOrThrow({ where: { id: messageId } })
      const { link, ics } = await context(tx, m)
      const text = link ? m.body.replaceAll(LINK_MARK, link) : m.body
      if (m.channel === 'sms') await smsSender().send({ to: m.recipient, text })
      else await mailer().send({ to: m.recipient, subject: m.subject ?? 'House Check', text, html: emailHtml(m.subject ?? 'House Check', text), ics })
      await tx.messageLog.update({ where: { id: m.id }, data: { status: 'sent', sentAt: new Date(), error: null } })
    }, { timeout: 60_000, maxWait: 10_000 })
  } catch (e) {
    const obsolete = e instanceof Obsolete
    const row = await db.messageLog.findUnique({ where: { id: messageId }, select: { error: true } })
    const attempt = Number(/^опит (\d+)/.exec(row?.error ?? '')?.[1] ?? 0) + 1
    // Provider texts may quote the address, so only the code is kept.
    const reason = obsolete ? e.message : String((e as { code?: unknown })?.code ?? (e as Error)?.name ?? 'грешка').slice(0, 60)
    await db.messageLog.updateMany({ where: { id: messageId, status: { not: 'sent' } }, data: { status: 'failed', error: `опит ${attempt}: ${reason}` } })
    if (obsolete) return log.info({ messageId }, 'message skipped as obsolete')
    throw e
  }
}

type Row = { requestId: string | null; template: string; recipient: string; channel: string; dedupeKey: string | null }

/** What is built only at the moment of sending: the secret link and the calendar file. */
async function context(tx: Tx, m: Row): Promise<{ link?: string; ics?: Mail['ics'] }> {
  const [type, entityId] = (m.dedupeKey ?? '').split(':')
  if (!type || !entityId || !m.recipient) throw new Obsolete('данните са изтрити')
  if (type === 'report.ready') return { link: await reportLink(tx, entityId, m.recipient) }
  const link = m.requestId && m.template.startsWith('client.') ? siteLink(`/z/${trackToken(m.requestId)}`) : undefined
  return { link, ics: type.startsWith('appointment.') ? await visitFile(tx, type, entityId, m) : undefined }
}

async function reportLink(tx: Tx, reportVersionId: string, recipient: string) {
  const v = await tx.reportVersion.findUnique({
    where: { id: reportVersionId },
    select: {
      version: true,
      report: { select: { id: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } }, inspection: { select: { request: { select: { status: true, client: { select: { email: true } } } } } } } },
    },
  })
  const request = v?.report.inspection.request
  if (!v || !request || !['approved', 'sent', 'closed'].includes(request.status)) throw new Obsolete('докладът не е одобрен')
  if (v.report.versions[0]!.version !== v.version) throw new Obsolete('има по-нова версия')
  if (request.client.email !== recipient) throw new Obsolete('имейлът на клиента е сменен')
  return (await createReportLink(tx, { reportId: v.report.id, kind: 'client' })).url
}

async function visitFile(tx: Tx, type: string, appointmentId: string, m: Row): Promise<Mail['ics']> {
  const a = await tx.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      requestId: true, startsAt: true, endsAt: true, status: true, sequence: true, engineer: { select: { name: true } },
      request: { select: { number: true, property: { select: { address: true, district: true, city: true } } } },
    },
  })
  if (!a) throw new Obsolete('часът вече не съществува')
  const cancel = m.template.includes('appointment_cancelled')
  if (!cancel && a.status !== 'active') throw new Obsolete('часът вече е променен')
  if (type === 'appointment.reminder' && a.startsAt <= new Date()) throw new Obsolete('огледът е минал')
  if (m.channel !== 'email' || type === 'appointment.reminder') return undefined
  const from = env().MAIL_FROM
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from
  return {
    method: cancel ? 'CANCEL' : 'REQUEST',
    content: buildIcs({
      method: cancel ? 'CANCEL' : 'REQUEST', uid: a.requestId,
      // A replaced visit is withdrawn with the number its successor already uses.
      sequence: a.status === 'moved' ? a.sequence + 1 : a.sequence,
      startsAt: a.startsAt, endsAt: a.endsAt, stamp: new Date(), attendee: m.recipient,
      organizer: { name: 'House Check', email: address },
      summary: `Оглед на жилище ${a.request.number}`, location: visitAddress(a.request.property),
      description: m.template.startsWith('client.') ? `Инженер: ${a.engineer.name}` : 'Оглед на House Check',
    }),
  }
}
