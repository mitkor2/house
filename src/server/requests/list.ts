import 'server-only'
import { z } from 'zod'
import type { Prisma } from '@/generated/prisma/client'
import { normalizePhone } from '@/domain/phone'
import { phoneFragments, STATUSES } from '@/domain/requests'
import { sofiaDay } from '@/domain/time'
import type { Status } from '@/domain/workflow'
import { db } from '../db'

export const PAGE_SIZE = 25
const BOARD_LIMIT = 15

const flag = z.literal('1').optional().catch(undefined)
/** Query string of /admin/requests. Anything malformed is ignored rather than refused. */
export const filtersSchema = z.object({
  q: z.string().trim().max(100).catch('').default(''),
  status: z.enum(STATUSES as [Status, ...Status[]]).optional().catch(undefined),
  /** a package id or 'none' = the client asked for advice */
  package: z.union([z.uuid(), z.literal('none')]).optional().catch(undefined),
  /** a partner id, 'any' or 'none' */
  partner: z.union([z.uuid(), z.enum(['any', 'none'])]).optional().catch(undefined),
  region: flag,
  duplicate: flag,
  decision: flag,
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  view: z.enum(['table', 'board']).catch('table').default('table'),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
})
export type Filters = z.infer<typeof filtersSchema>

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
export function filterWhere(f: Filters): Prisma.RequestWhereInput {
  return {
    AND: [
      searchWhere(f.q),
      f.status ? { status: f.status } : {},
      f.package ? { packageId: f.package === 'none' ? null : f.package } : {},
      f.partner ? { partnerId: f.partner === 'none' ? null : f.partner === 'any' ? { not: null } : f.partner } : {},
      f.region ? { outOfRegion: true } : {},
      f.duplicate ? { duplicateOfId: { not: null } } : {},
      f.decision ? { needsDecision: true } : {},
      f.from ? { createdAt: { gte: sofiaDay(f.from).start } } : {},
      f.to ? { createdAt: { lt: sofiaDay(f.to).end } } : {},
    ],
  }
}

/** No internal money or notes in lists. */
export const rowSelect = {
  id: true, number: true, status: true, createdAt: true, callAt: true, noAnswerCount: true, needsDecision: true,
  outOfRegion: true, duplicateOfId: true, grossCents: true, asap: true, signingDeadline: true, callTime: true,
  client: { select: { name: true, phone: true } },
  property: { select: { type: true, city: true, district: true, address: true, areaDm2: true } },
  package: { select: { name: true } },
  partner: { select: { name: true } },
  appointments: { where: { status: 'active' }, select: { startsAt: true, engineer: { select: { name: true } } } },
} satisfies Prisma.RequestSelect
export type RequestRow = Prisma.RequestGetPayload<{ select: typeof rowSelect }>

const newestFirst = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.RequestOrderByWithRelationInput[]

export async function listRequests(f: Filters) {
  const where = filterWhere(f)
  const total = await db.request.count({ where })
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(f.page, pages)
  const rows = await db.request.findMany({ where, select: rowSelect, orderBy: newestFirst, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE })
  return { rows, total, page, pages }
}

/** One column per state, newest first; finished states only when asked for. */
export async function boardRequests(f: Filters) {
  const where = filterWhere(f)
  const counts = new Map((await db.request.groupBy({ by: ['status'], where, _count: true })).map((c) => [c.status, c._count]))
  const statuses = f.status ? [f.status] : STATUSES.filter((s) => s !== 'closed' && s !== 'cancelled')
  return Promise.all(statuses.map(async (status) => {
    const total = counts.get(status) ?? 0
    const rows = total ? await db.request.findMany({ where: { AND: [where, { status }] }, select: rowSelect, orderBy: newestFirst, take: BOARD_LIMIT }) : []
    return { status, total, rows }
  }))
}

/** Ids only: the screen compares them with what it already knows, so nothing is missed between two polls. */
export async function recentRequestIds(): Promise<string[]> {
  return (await db.request.findMany({ select: { id: true }, orderBy: newestFirst, take: 30 })).map((r) => r.id)
}
