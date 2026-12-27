import 'server-only'
import { z } from 'zod'
import { siteLink } from '../addresses'
import { db } from '../db'

export const SHOWN = 50
/** Admin only: holds the partner's discount. */
export async function partnerList() {
  const rows = await db.partner.findMany({
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
    select: { id: true, code: true, name: true, kind: true, contact: true, discountCents: true, active: true, _count: { select: { requests: true } } },
  })
  return rows.map(({ _count, ...p }) => ({ ...p, requests: _count.requests, link: siteLink(`/?ref=${encodeURIComponent(p.code)}`) }))
}
/** null when there is no such partner. `requests` holds the last SHOWN ones. */
export async function partnerDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null
  const p = await db.partner.findUnique({
    where: { id },
    select: {
      id: true, name: true, code: true, kind: true, contact: true, discountCents: true, active: true, _count: { select: { requests: true } },
      requests: { orderBy: { createdAt: 'desc' }, take: SHOWN, select: { id: true, number: true, status: true, createdAt: true } },
    },
  })
  if (!p) return null
  const { _count, ...rest } = p
  return { ...rest, total: _count.requests }
}
