import 'server-only'
import { headers } from 'next/headers'
import { hmac } from './crypto'
import { db } from './db'
import { env } from './env'
import { AppError } from './errors'

/** Atomic fixed window. Returns false when the limit is exceeded. */
export async function hit(scope: string, subject: string, limit: number, windowSec: number): Promise<boolean> {
  const key = `${scope}:${hmac('rate-limit', subject)}`
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (key, count, window_ends_at) VALUES (${key}, 1, now() + make_interval(secs => ${windowSec}))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_ends_at < now() THEN 1 ELSE rate_limits.count + 1 END,
      window_ends_at = CASE WHEN rate_limits.window_ends_at < now() THEN EXCLUDED.window_ends_at ELSE rate_limits.window_ends_at END
    RETURNING count`
  return (rows[0]?.count ?? 0) <= limit
}
export async function enforce(scope: string, subject: string, limit: number, windowSec: number) {
  if (!(await hit(scope, subject, limit, windowSec))) throw new AppError(429, 'Твърде много опити. Опитайте по-късно.', 'rate_limited')
}
/** Per-visitor limit. X-Forwarded-For is trusted only behind our own proxy, which appends the real peer last. */
export async function enforceIp(scope: string, limit: number, windowSec: number) {
  // Without a trusted proxy the address is unknown; one shared bucket would let a single visitor lock out everybody.
  if (env().TRUST_PROXY !== 'true') return
  const ip = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown'
  await enforce(scope, ip, limit, windowSec)
}
