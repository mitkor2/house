import 'server-only'
import type { SessionUser } from './auth/session'
import { db } from './db'
import { forbidden } from './errors'

export type Spread = { count: number; medianMin: number; averageMin: number } | null
export type SourceRow = { label: string; requests: number; visits: number }

/** Minutes; null when there is nothing to measure. */
export function spread(ms: number[]): Spread {
  if (!ms.length) return null
  const s = [...ms].sort((a, b) => a - b)
  const mid = s.length >> 1
  const median = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
  return { count: s.length, medianMin: Math.round(median / 60_000), averageMin: Math.round(s.reduce((a, b) => a + b, 0) / s.length / 60_000) }
}

/** All figures follow the requests SUBMITTED in [from, to), so counts, conversion and money describe the same set. */
export async function stats(from: Date, to: Date) {
  const requests = await db.request.findMany({
    where: { createdAt: { gte: from, lt: to } },
    select: {
      createdAt: true, status: true, source: true, partner: { select: { name: true } },
      calls: { orderBy: { createdAt: 'asc' }, take: 1, select: { createdAt: true } },
      events: { where: { toStatus: { in: ['scheduled', 'in_progress', 'sent'] } }, orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true } },
    },
  })
  const rows = requests.map((r) => {
    const first = (s: string) => r.events.find((e) => e.toStatus === s)?.createdAt
    return { ...r, scheduled: !!first('scheduled'), visitAt: first('in_progress'), sentAt: first('sent'), calledAt: r.calls[0]?.createdAt }
  })
  const sources = new Map<string, SourceRow>()
  for (const r of rows) {
    const label = r.partner ? `Партньор: ${r.partner.name}` : (r.source === 'site' ? 'Сайт' : r.source === 'phone' ? 'Обаждане' : r.source?.trim() || 'Директно или непосочено')
    const s = sources.get(label) ?? { label, requests: 0, visits: 0 }
    s.requests++
    if (r.visitAt) s.visits++
    sources.set(label, s)
  }
  return {
    requests: rows.length,
    scheduled: rows.filter((r) => r.scheduled).length,
    visits: rows.filter((r) => r.visitAt).length,
    reports: rows.filter((r) => r.sentAt).length,
    cancelled: rows.filter((r) => r.status === 'cancelled').length,
    notCalled: rows.filter((r) => !r.calledAt && r.status !== 'cancelled').length,
    firstCall: spread(rows.flatMap((r) => (r.calledAt ? [r.calledAt.getTime() - r.createdAt.getTime()] : []))),
    toReport: spread(rows.flatMap((r) => (r.visitAt && r.sentAt ? [r.sentAt.getTime() - r.visitAt.getTime()] : []))),
    sources: [...sources.values()].sort((a, b) => b.requests - a.requests || a.label.localeCompare(b.label, 'bg')),
    createdAt: rows.map((r) => r.createdAt),
  }
}

/** INTERNAL money, admin only. Counts requests whose visit took place and that were not cancelled. */
export async function moneyStats(from: Date, to: Date, actor: SessionUser) {
  if (!actor.roles.includes('admin')) throw forbidden()
  const rows = await db.request.findMany({
    where: { createdAt: { gte: from, lt: to }, status: { not: 'cancelled' }, events: { some: { toStatus: 'in_progress' } } },
    select: { netCents: true, grossCents: true, engineerFeeCents: true, partnerDiscountCents: true, inspection: { select: { engineer: { select: { id: true, name: true } } } }, appointments: { where: { status: 'active' }, select: { engineer: { select: { id: true, name: true } } } } },
  })
  const engineers = new Map<string, { name: string; visits: number; feeCents: number; withoutFee: number }>()
  const sum = { visits: rows.length, netCents: 0, grossCents: 0, feeCents: 0, discountCents: 0, withoutPrice: 0, withoutFee: 0 }
  for (const r of rows) {
    sum.netCents += r.netCents ?? 0
    sum.grossCents += r.grossCents ?? 0
    sum.feeCents += r.engineerFeeCents ?? 0
    sum.discountCents += r.partnerDiscountCents ?? 0
    if (r.netCents === null) sum.withoutPrice++
    if (r.engineerFeeCents === null) sum.withoutFee++
    const e = r.inspection?.engineer ?? r.appointments[0]?.engineer
    if (!e) continue
    const x = engineers.get(e.id) ?? { name: e.name, visits: 0, feeCents: 0, withoutFee: 0 }
    x.visits++
    x.feeCents += r.engineerFeeCents ?? 0
    if (r.engineerFeeCents === null) x.withoutFee++
    engineers.set(e.id, x)
  }
  return { ...sum, remainderCents: sum.netCents - sum.feeCents - sum.discountCents, engineers: [...engineers.values()].sort((a, b) => b.visits - a.visits) }
}
