import { randomUUID } from 'node:crypto'
import type { RoleName } from '@/generated/prisma/client'
import { hashToken, trackToken } from '@/server/crypto'
import { db } from '@/server/db'

/** Invented people only. */
export function createUser(...roles: RoleName[]) {
  return db.user.create({
    data: { email: `${randomUUID()}@test.invalid`, name: 'Тест Човек', passwordHash: 'x', feeCents: 7777, roles: { create: roles.map((role) => ({ role })) } },
  })
}
let n = 0
export async function createRequest(over: { type?: 'apartment' | 'house'; areaDm2?: number } = {}) {
  const id = randomUUID()
  n += 1
  const phone = `+35988${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
  return db.request.create({
    data: {
      id, number: `T-${process.pid}-${n}-${id.slice(0, 6)}`, consentAt: new Date(), consentVersion: 'test', trackTokenHash: hashToken(trackToken(id)),
      client: { create: { name: 'Тест Клиент', phone } },
      property: { create: { type: over.type ?? 'apartment', city: 'София', areaDm2: over.areaDm2 ?? 6200 } },
    },
    include: { client: true, property: true },
  })
}
