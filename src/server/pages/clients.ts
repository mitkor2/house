import 'server-only'
import { z } from 'zod'
import { normalizePhone } from '@/domain/phone'
import { CLIENTS_PER_PAGE } from '@/domain/requests'
import { db } from '../db'

/** One page of clients by name, phone or e-mail, newest first. */
export async function clientList({ q, page, erased }: { q: string; page: number; erased: boolean }) {
  // "0877 190" typed from memory: compare digits, with the leading 0 replaced by the country code.
  const digits = q.replace(/\D/g, '').replace(/^0+/, '')
  const phone = normalizePhone(q)
  const where = {
    ...(erased ? {} : { anonymizedAt: null }),
    ...(q ? { OR: [
      { name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } },
      ...(phone ? [{ phone }] : digits.length >= 3 && !/\p{L}/u.test(q) ? [{ phone: { contains: digits } }] : []),
    ] } : {}),
  }
  const [clients, total] = await Promise.all([
    db.client.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * CLIENTS_PER_PAGE, take: CLIENTS_PER_PAGE,
      select: { id: true, name: true, phone: true, email: true, anonymizedAt: true, createdAt: true, _count: { select: { requests: true } }, requests: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
    }),
    db.client.count({ where }),
  ])
  return { clients, total }
}

/** One client with all requests; null for an unknown id. */
export async function clientDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null
  return db.client.findUnique({
    where: { id },
    select: {
      id: true, name: true, phone: true, email: true, createdAt: true, anonymizedAt: true,
      requests: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, number: true, status: true, createdAt: true, grossCents: true, contactRole: true, package: { select: { name: true } },
          property: { select: { type: true, city: true, district: true, address: true, areaDm2: true } },
          appointments: { where: { status: 'active' }, select: { startsAt: true, engineer: { select: { name: true } } } },
        },
      },
    },
  })
}
