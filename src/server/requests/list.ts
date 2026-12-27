import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { normalizePhone } from '@/domain/phone'
import { callOrder, REQUEST_TABS, type Filters } from '@/domain/request-filters'
import { phoneFragments } from '@/domain/requests'
import { db } from '../db'

export const PAGE_SIZE = 25
const OPEN_LIMIT = 200

/** Prisma passes % and _ through to ILIKE as wildcards. */
const like = (s: string) => ({ contains: s.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const })

export function searchWhere(q: string): Prisma.RequestWhereInput {
  const text = q.trim()
  if (!text) return {}
  const phone = normalizePhone(text)
  const parts = phoneFragments(text)
  // Every word must match somewhere, so „Иванов Младост“ narrows the list.
  const words: Prisma.RequestWhereInput = {
    AND: text.split(/\s+/).slice(0, 8).map((w) => ({
      OR: [
        { number: like(w) }, { client: { name: like(w) } },
        { property: { OR: [{ address: like(w) }, { district: like(w) }, { city: like(w) }] } },
      ],
    })),
  }
  return {
    OR: [
      words,
      ...(phone ? [{ client: { phone } }] : []),
      ...(parts ?? []).map((p) => ({ client: { phone: { contains: p } } })),
    ],
  }
}
/** No internal money and no internal note in lists. */
export const rowSelect = {
  id: true, number: true, status: true, createdAt: true, callAt: true, noAnswerCount: true, needsDecision: true,
  outOfRegion: true, duplicateOfId: true, grossCents: true, asap: true, signingDeadline: true, callTime: true, source: true, clientNote: true,
  client: { select: { name: true, phone: true } },
  property: { select: { type: true, city: true, district: true, address: true, areaDm2: true } },
  package: { select: { name: true } },
  appointments: { where: { status: 'active' }, select: { startsAt: true, engineer: { select: { name: true } } } },
} satisfies Prisma.RequestSelect
export type RequestRow = Prisma.RequestGetPayload<{ select: typeof rowSelect }>

const newestFirst = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.RequestOrderByWithRelationInput[]

/** „За обаждане“ and „Насрочени“ are worked through by time, so they come whole; „Всички“ and a search come in pages. */
export async function listRequests(f: Filters, now = new Date()) {
  const statuses = REQUEST_TABS[f.tab].statuses
  const where: Prisma.RequestWhereInput = statuses ? { status: { in: [...statuses] } } : searchWhere(f.q)
  const total = await db.request.count({ where })
  if (statuses) {
    const rows = await db.request.findMany({ where, select: rowSelect, orderBy: newestFirst, take: OPEN_LIMIT })
    const start = (r: RequestRow) => r.appointments[0]?.startsAt.getTime() ?? 0
    return { rows: f.tab === 'call' ? callOrder(rows, now) : rows.toSorted((a, b) => start(a) - start(b)), total, page: 1, pages: 1 }
  }
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(f.page, pages)
  const rows = await db.request.findMany({ where, select: rowSelect, orderBy: newestFirst, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE })
  return { rows, total, page, pages }
}
/** How many wait in each working list. */
export async function requestCounts(): Promise<{ call: number; visits: number }> {
  const count = (tab: 'call' | 'visits') => db.request.count({ where: { status: { in: [...REQUEST_TABS[tab].statuses] } } })
  const [call, visits] = await Promise.all([count('call'), count('visits')])
  return { call, visits }
}

/** Ids only: the screen compares them with what it already knows, so nothing is missed between two polls. */
export async function recentRequestIds(): Promise<string[]> {
  return (await db.request.findMany({ select: { id: true }, orderBy: newestFirst, take: 30 })).map((r) => r.id)
}
