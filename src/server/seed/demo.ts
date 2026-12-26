import 'server-only'
import type { PrismaClient, RoleName } from '@/generated/prisma/client'
import { hashPassword } from '../auth/password'

export const DEMO_PASSWORD = 'demo-parola-2026'
/** Invented people for development. */
export const DEMO_USERS: { email: string; name: string; roles: RoleName[]; feeCents?: number }[] = [
  { email: 'admin@demo.invalid', name: 'Демо Админ', roles: ['admin'] },
  { email: 'engineer@demo.invalid', name: 'Демо Инженер Първи', roles: ['engineer'], feeCents: 7777 },
  { email: 'engineer2@demo.invalid', name: 'Демо Инженер Втори', roles: ['engineer', 'reviewer'], feeCents: 8888 },
  { email: 'reviewer@demo.invalid', name: 'Демо Проверяващ', roles: ['reviewer'] },
]
export async function seedDemoUsers(db: PrismaClient) {
  const passwordHash = await hashPassword(DEMO_PASSWORD)
  for (const { roles, ...u } of DEMO_USERS)
    await db.user.upsert({ where: { email: u.email }, update: {}, create: { ...u, passwordHash, roles: { create: roles.map((role) => ({ role })) } } })
}
