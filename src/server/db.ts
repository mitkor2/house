import 'server-only'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'

const g = globalThis as { hcDb?: PrismaClient }
const create = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })
export const db = (g.hcDb ??= create())
export type Tx = Prisma.TransactionClient

/** True for a violation of the named constraint, whatever layer reports it. */
export function violates(e: unknown, constraint: string): boolean {
  const seen = new Set<unknown>()
  const walk = (x: unknown): boolean => {
    if (typeof x === 'string') return x.includes(constraint)
    if (!x || typeof x !== 'object' || seen.has(x)) return false
    seen.add(x)
    return [...Object.values(x), x instanceof Error ? x.message : null, x instanceof Error ? x.cause : null].some(walk)
  }
  return walk(e)
}
