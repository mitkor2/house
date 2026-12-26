import 'server-only'
import type { Status } from '@/domain/workflow'
import { db } from '../db'
import { visitAddress } from '../messaging/notify'

export type Visit = {
  id: string; requestId: string; engineerId: string; startsAt: Date; endsAt: Date; blockedUntil: Date
  number: string; status: Status; client: string; address: string; packageName: string | null
}
/** Active visits in a period and the engineers to show: the active ones plus anybody who still has a visit. */
export async function calendar(from: Date, to: Date, engineerId?: string) {
  const rows = await db.appointment.findMany({
    where: { status: 'active', startsAt: { gte: from, lt: to }, ...(engineerId ? { engineerId } : {}) },
    orderBy: { startsAt: 'asc' },
    select: {
      id: true, requestId: true, engineerId: true, startsAt: true, endsAt: true, blockedUntil: true,
      request: { select: { number: true, status: true, client: { select: { name: true } }, package: { select: { name: true } }, property: { select: { address: true, district: true, city: true } } } },
    },
  })
  const all = await db.user.findMany({
    where: { OR: [{ active: true, roles: { some: { role: 'engineer' } } }, { id: { in: rows.map((r) => r.engineerId) } }] },
    orderBy: { name: 'asc' }, select: { id: true, name: true },
  })
  const visits = rows.map(({ request: r, ...a }): Visit => ({ ...a, number: r.number, status: r.status, client: r.client.name, address: visitAddress(r.property), packageName: r.package?.name ?? null }))
  return { visits, engineers: all, shown: engineerId ? all.filter((e) => e.id === engineerId) : all }
}
