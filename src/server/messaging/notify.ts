import 'server-only'
import type { MessageChannel } from '@/generated/prisma/client'
import { ACCESS_LABEL, PROPERTY_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { formatDate, formatTime } from '@/domain/time'
import { formatArea } from '@/domain/units'
import { sha256 } from '../crypto'
import type { Tx } from '../db'
import { staffLink } from '../addresses'
import { log } from '../log'
import { enqueue } from '../queue'
import { getSetting } from '../settings'
import { fill, LINK_MARK, TEMPLATES } from './templates'

/** Every message the platform sends. */
export type NotifyEvent =
  | { type: 'request.received'; requestId: string } // client (if e-mail) + team
  | { type: 'appointment.confirmed'; appointmentId: string } // client: e-mail with .ics, else SMS; engineer e-mail
  | { type: 'appointment.moved'; appointmentId: string; previousStartsAt: string }
  | { type: 'appointment.cancelled'; appointmentId: string }
  | { type: 'appointment.reminder'; appointmentId: string }
  /** Call after transition() in the same transaction, so a second submit or return is a new message. */
  | { type: 'inspection.submitted'; inspectionId: string } // the other admins
  | { type: 'inspection.returned'; inspectionId: string } // engineer
  /** The link token is minted inside the delivery job, so it is never stored. */
  | { type: 'report.ready'; reportVersionId: string } // client only

type Values = Record<string, string>
type Outgoing = { requestId: string; template: string; channel: MessageChannel; recipient: string; values: Values; dedupeKey: string }

const PROPERTY = { type: true, city: true, district: true, address: true, areaDm2: true, entranceBell: true, accessPerson: true, parkingNote: true } as const
/** Explicit select: no price, fee, discount or internal note is ever loaded here. */
const REQUEST = {
  id: true, number: true, accessBy: true, callTime: true, clientNote: true,
  client: { select: { name: true, email: true, phone: true, anonymizedAt: true } }, property: { select: PROPERTY },
} as const
type RequestInfo = {
  id: string; number: string; accessBy: string | null; callTime: string | null; clientNote: string | null
  client: { name: string; email: string | null; phone: string; anonymizedAt: Date | null }
  property: { type: 'apartment' | 'house' | null; city: string; district: string | null; address: string | null; areaDm2: number | null; entranceBell: string | null; accessPerson: string | null; parkingNote: string | null }
}

const join = (...parts: (string | null | undefined | false)[]) => parts.map((p) => p && p.trim()).filter(Boolean).join(', ')
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)
export const visitAddress = (p: { address: string | null; district: string | null; city: string }) => join(p.address, p.district, p.city)

function requestValues(r: RequestInfo): Values {
  const access = join(
    r.property.accessPerson ?? (r.accessBy && r.accessBy in ACCESS_LABEL ? ACCESS_LABEL[r.accessBy as keyof typeof ACCESS_LABEL] : null),
    r.property.entranceBell && `вход и звънец: ${r.property.entranceBell}`, r.property.parkingNote && `паркиране: ${r.property.parkingNote}`,
  )
  return {
    '{номер}': r.number, '{адрес}': visitAddress(r.property), '{достъп}': access || 'не е уточнен',
    '{имот}': join(r.property.type && PROPERTY_LABEL[r.property.type], r.property.areaDm2 !== null && formatArea(r.property.areaDm2), r.property.district, r.property.city) || 'още не е уточнен',
  }
}

/** E-mail first, SMS when there is no e-mail. */
function toClient(r: RequestInfo, template: string, values: Values, key: string): Outgoing[] {
  if (r.client.anonymizedAt) return []
  const v = { ...values, '{име}': r.client.name, '{линк}': LINK_MARK }
  const base = { requestId: r.id, values: v, dedupeKey: `${key}:client` }
  if (r.client.email) return [{ ...base, template, channel: 'email', recipient: r.client.email }]
  if (!TEMPLATES[`${template}_sms`]) return []
  return [{ ...base, template: `${template}_sms`, channel: 'sms', recipient: r.client.phone, values: { ...v, '{адрес}': cut(values['{адрес}'] ?? '', 50) } }]
}

/** Writes message_log rows inside the caller's transaction; returns ids for flushMessages(). */
export async function notify(tx: Tx, event: NotifyEvent): Promise<string[]> {
  const [out, custom, phone] = [await compose(tx, event), await getSetting('messageTemplates', tx), await getSetting('contactPhone', tx)]
  const ids: string[] = []
  for (const m of out) {
    const t = TEMPLATES[m.template]!
    const values = { ...m.values, '{телефон}': formatPhone(phone) }
    const subject = t.channel === 'email' ? fill(custom[m.template]?.subject.trim() || t.subject, values).replace(/\s+/g, ' ') : null
    let body = fill(custom[m.template]?.body.trim() || t.body, values)
    // An edited template must not lose the one thing the client needs from this message.
    if (m.template === 'client.report_ready' && !body.includes(LINK_MARK)) body += `\n\nВижте доклада: ${LINK_MARK}`
    const { count } = await tx.messageLog.createMany({
      data: [{ requestId: m.requestId, channel: m.channel, template: m.template, recipient: m.recipient, subject, body, dedupeKey: m.dedupeKey }], skipDuplicates: true,
    })
    const row = await tx.messageLog.findUniqueOrThrow({ where: { dedupeKey: m.dedupeKey }, select: { id: true, status: true } })
    // Asking again retries a failed message and never repeats a sent one.
    if (!count && row.status === 'failed') await tx.messageLog.update({ where: { id: row.id }, data: { status: 'queued', error: null } })
    if (count || row.status !== 'sent') ids.push(row.id)
  }
  return ids
}

async function compose(tx: Tx, event: NotifyEvent): Promise<Outgoing[]> {
  switch (event.type) {
    case 'request.received': {
      const r = await tx.request.findUniqueOrThrow({ where: { id: event.requestId }, select: REQUEST })
      const key = `${event.type}:${r.id}`
      const values = requestValues(r)
      const team = await getSetting('teamEmail', tx)
      const recipients = team ? [team] : (await tx.user.findMany({ where: { active: true, roles: { some: { role: 'admin' } } }, select: { email: true } })).map((u) => u.email)
      const teamValues = { ...values, '{име}': r.client.name, '{телефон_клиент}': formatPhone(r.client.phone), '{обаждане}': r.callTime?.trim() || 'не е посочено', '{бележка}': r.clientNote?.trim() || 'без бележка', '{линк}': staffLink(`/admin/requests/${r.id}`) }
      return [
        ...toClient(r, 'client.request_received', values, key),
        ...recipients.map((recipient): Outgoing => ({ requestId: r.id, template: 'team.request_received', channel: 'email', recipient, values: teamValues, dedupeKey: `${key}:team:${sha256(recipient).slice(0, 12)}` })),
      ]
    }
    case 'appointment.confirmed': case 'appointment.moved': case 'appointment.cancelled': case 'appointment.reminder':
      return composeVisit(tx, event)
    case 'inspection.submitted': case 'inspection.returned': {
      const i = await tx.inspection.findUniqueOrThrow({
        where: { id: event.inspectionId }, select: { engineerId: true, reviewerId: true, returnNote: true, submittedAt: true, engineer: { select: { id: true, name: true, email: true, active: true } }, request: { select: REQUEST } },
      })
      const toStatus = event.type === 'inspection.submitted' ? 'submitted' as const : 'returned' as const
      const last = await tx.requestEvent.findFirst({ where: { requestId: i.request.id, toStatus }, orderBy: { createdAt: 'desc' }, select: { id: true, note: true } })
      const key = `${event.type}:${event.inspectionId}:${last?.id ?? i.submittedAt?.getTime() ?? 0}`
      const values = { ...requestValues(i.request), '{бележка}': i.returnNote?.trim() || last?.note || 'без бележка' }
      const mail = (u: { id: string; name: string; email: string }, template: string, path: string): Outgoing =>
        ({ requestId: i.request.id, template, channel: 'email', recipient: u.email, values: { ...values, '{име}': u.name, '{линк}': staffLink(path) }, dedupeKey: `${key}:${u.id}` })
      if (toStatus === 'returned') return i.engineer.active ? [mail(i.engineer, 'engineer.inspection_returned', '/engineer')] : []
      const admins = (id?: string) => tx.user.findMany({ where: { AND: [{ id: { not: i.engineerId } }, id ? { id } : {}], active: true, roles: { some: { role: 'admin' } } }, select: { id: true, name: true, email: true } })
      // A second submit goes back to whoever returned it. An admin needs no mail about an inspection of their own.
      let people = i.reviewerId ? await admins(i.reviewerId) : []
      if (!people.length && i.reviewerId !== i.engineerId) people = await admins()
      return people.map((u) => mail(u, 'reviewer.inspection_submitted', '/admin/reports'))
    }
    case 'report.ready': {
      const v = await tx.reportVersion.findUniqueOrThrow({ where: { id: event.reportVersionId }, select: { report: { select: { inspection: { select: { request: { select: REQUEST } } } } } } })
      const r = v.report.inspection.request
      // The address is part of the key: a corrected e-mail gets its own message.
      return toClient(r, 'client.report_ready', requestValues(r), `${event.type}:${event.reportVersionId}:${sha256(r.client.email ?? '').slice(0, 12)}`)
    }
  }
}

async function composeVisit(tx: Tx, event: Extract<NotifyEvent, { appointmentId: string }>): Promise<Outgoing[]> {
  const a = await tx.appointment.findUniqueOrThrow({
    where: { id: event.appointmentId },
    select: { id: true, startsAt: true, endsAt: true, sequence: true, engineer: { select: { id: true, name: true, email: true } }, request: { select: REQUEST } },
  })
  const r = a.request
  const at = (d: Date) => ({ '{дата}': formatDate(d), '{час}': formatTime(d) })
  const before = event.type === 'appointment.moved' ? new Date(event.previousStartsAt) : a.startsAt
  const values = { ...requestValues(r), ...at(a.startsAt), '{край}': formatTime(a.endsAt), '{инженер}': a.engineer.name, '{стара_дата}': formatDate(before), '{стар_час}': formatTime(before) }
  const engineer = (u: typeof a.engineer, template: string, v: Values, appointmentId = a.id): Outgoing =>
    ({ requestId: r.id, template, channel: 'email', recipient: u.email, values: { ...v, '{име}': u.name, '{линк}': staffLink('/engineer') }, dedupeKey: `${event.type}:${appointmentId}:${template}:${u.id}` })
  const key = `${event.type}:${a.id}`
  switch (event.type) {
    case 'appointment.confirmed':
      return [...toClient(r, 'client.appointment_confirmed', values, key), engineer(a.engineer, 'engineer.appointment_confirmed', values)]
    case 'appointment.cancelled':
      return [...toClient(r, 'client.appointment_cancelled', values, key), engineer(a.engineer, 'engineer.appointment_cancelled', values)]
    case 'appointment.reminder':
      return toClient(r, 'client.appointment_reminder', values, key)
    case 'appointment.moved': {
      const old = await tx.appointment.findFirst({
        where: { requestId: r.id, status: 'moved', sequence: { lt: a.sequence } }, orderBy: { sequence: 'desc' },
        select: { id: true, startsAt: true, endsAt: true, engineer: { select: { id: true, name: true, email: true } } },
      })
      const client = toClient(r, 'client.appointment_moved', values, key)
      if (!old || old.engineer.id === a.engineer.id) return [...client, engineer(a.engineer, 'engineer.appointment_moved', values)]
      // Another engineer takes over: for them it is a new visit, for the previous one it is gone.
      return [
        ...client,
        engineer(a.engineer, 'engineer.appointment_confirmed', values),
        engineer(old.engineer, 'engineer.appointment_cancelled', { ...values, ...at(old.startsAt), '{край}': formatTime(old.endsAt) }, old.id),
      ]
    }
  }
}

/** Call after commit. A failed enqueue is not an error for the caller: the hourly job picks the rows up. */
export async function flushMessages(ids: string[]) {
  for (const messageId of ids)
    await enqueue('message.send', { messageId }, { singletonKey: messageId }).catch((e) => log.error({ err: e, messageId }, 'enqueue failed'))
}
