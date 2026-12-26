import 'server-only'
import { z } from 'zod'
import { formatEuro } from '@/domain/units'
import { CALL_OUTCOME_LABEL, STATUS_LABEL } from '@/domain/labels'
import { formatDateTime, formatTime } from '@/domain/time'
import { db } from '../db'
import { priceState } from './update'

/** Everything the call screen shows. ADMIN ONLY: contains internal money and the internal note. */
export async function loadRequest(id: string) {
  if (!z.uuid().safeParse(id).success) return null
  const r = await db.request.findUnique({
    where: { id },
    select: {
      id: true, number: true, status: true, packageId: true, preferredSlots: true, asap: true, signingDeadline: true, accessBy: true, callTime: true,
      contactRole: true, clientNote: true, internalNote: true, engineerFeeCents: true, partnerDiscountCents: true, outOfRegion: true, source: true,
      noAnswerCount: true, needsDecision: true, callAt: true, cancelReason: true, createdAt: true,
      client: { select: { id: true, name: true, phone: true, email: true } },
      property: {
        select: {
          type: true, city: true, district: true, address: true, areaDm2: true, floor: true, stage: true, construction: true, roomsCount: true, listingUrl: true,
          hasGas: true, hasTerrace: true, terraceEnclosed: true, hasPlan: true, basementAccess: true, roofAccess: true, entranceBell: true, accessPerson: true, parkingNote: true,
        },
      },
      package: { select: { id: true, name: true, durationMin: true } },
      partner: { select: { name: true, discountCents: true } },
      duplicateOf: { select: { id: true, number: true } },
      duplicates: { select: { id: true, number: true } },
      inspection: { select: { id: true, report: { select: { id: true, _count: { select: { versions: true } } } } } },
      appointments: { orderBy: { createdAt: 'asc' }, select: { id: true, startsAt: true, endsAt: true, status: true, createdAt: true, createdById: true, engineer: { select: { name: true } } } },
    },
  })
  if (!r) return null
  const [packages, price, history, earlier] = await Promise.all([
    db.package.findMany({ where: r.packageId ? { OR: [{ active: true }, { id: r.packageId }] } : { active: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true } }),
    priceState(id),
    loadHistory(id, r.appointments),
    db.request.findMany({ where: { clientId: r.client.id, id: { not: id } }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, number: true, status: true } }),
  ])
  return { ...r, packages, price, history, earlier }
}
export type RequestDetail = NonNullable<Awaited<ReturnType<typeof loadRequest>>>

export type HistoryItem = { key: string; at: Date; title: string; note: string | null; who: string | null }

const MESSAGE_LABEL: Record<string, string> = {
  'request.received': 'Приета заявка', 'appointment.confirmed': 'Потвърден час', 'appointment.moved': 'Преместен час', 'appointment.cancelled': 'Отменен час',
  'appointment.reminder': 'Напомняне за огледа', 'inspection.submitted': 'Предаден оглед', 'inspection.returned': 'Върнат оглед', 'report.ready': 'Готов доклад',
}
const MESSAGE_STATUS = { queued: 'чака изпращане', sent: 'изпратен', failed: 'неуспешен' } as const

async function loadHistory(requestId: string, appointments: { id: string; startsAt: Date; endsAt: Date; status: string; createdAt: Date; createdById: string; engineer: { name: string } }[]): Promise<HistoryItem[]> {
  const [events, calls, messages, prices] = await Promise.all([
    db.requestEvent.findMany({ where: { requestId }, select: { id: true, actorId: true, fromStatus: true, toStatus: true, note: true, createdAt: true } }),
    db.callAttempt.findMany({ where: { requestId }, select: { id: true, actorId: true, outcome: true, callbackAt: true, note: true, createdAt: true } }),
    db.messageLog.findMany({ where: { requestId }, select: { id: true, channel: true, template: true, subject: true, status: true, createdAt: true } }),
    db.auditLog.findMany({ where: { entity: 'request', entityId: requestId, action: { in: ['request.price_applied', 'request.price_agreed', 'request.keep_calling'] } }, select: { id: true, actorId: true, action: true, details: true, createdAt: true } }),
  ])
  const ids = [...events, ...calls, ...prices].map((x) => x.actorId).concat(appointments.map((a) => a.createdById)).filter((x) => x !== null)
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
  const who = (id: string | null) => (id ? names.get(id) ?? null : 'Системата')
  const money = (v: unknown) => (typeof v === 'number' ? formatEuro(v) : 'по запитване')

  const items: HistoryItem[] = [
    ...events.map((e) => ({
      key: e.id, at: e.createdAt, note: e.note, who: who(e.actorId),
      title: e.fromStatus ? `${STATUS_LABEL[e.fromStatus]} → ${STATUS_LABEL[e.toStatus]}` : 'Подадена заявка',
    })),
    ...calls.map((c) => ({
      key: c.id, at: c.createdAt, note: c.note, who: who(c.actorId),
      title: `Обаждане: ${CALL_OUTCOME_LABEL[c.outcome]}${c.callbackAt ? `, ${formatDateTime(c.callbackAt)}` : ''}`,
    })),
    ...appointments.map((a, i) => ({
      key: a.id, at: a.createdAt, note: { active: null, moved: 'Този час вече не важи', cancelled: 'Часът е отменен' }[a.status] ?? null, who: who(a.createdById),
      title: `${appointments.slice(0, i).some((p) => p.status === 'moved') ? 'Преместен час' : 'Запазен час'}: ${formatDateTime(a.startsAt)} до ${formatTime(a.endsAt)}, ${a.engineer.name}`,
    })),
    ...messages.map((m) => ({
      key: m.id, at: m.createdAt, note: null, who: null,
      title: `${m.channel === 'sms' ? 'SMS' : 'Имейл'}: ${MESSAGE_LABEL[m.template] ?? m.subject ?? m.template} (${MESSAGE_STATUS[m.status]})`,
    })),
    ...prices.map((p) => {
      const d = p.details as { fromGrossCents?: number | null; toGrossCents?: number | null }
      return {
        key: `a${p.id}`, at: p.createdAt, note: null, who: who(p.actorId),
        title: p.action !== 'request.keep_calling' ? `${p.action === 'request.price_agreed' ? 'Договорена цена' : 'Нова цена'}: ${money(d.toGrossCents)} (преди ${money(d.fromGrossCents)})` : 'Решение: продължаваме с обажданията',
      }
    }),
  ]
  return items.sort((x, y) => y.at.getTime() - x.at.getTime())
}
