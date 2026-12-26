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
/** X-Forwarded-For is trusted only behind our own proxy, which appends the real peer last. Null = unknown. */
async function visitorIp(): Promise<string | null> {
  if (env().TRUST_PROXY !== 'true') return null
  const ip = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown'
  return ipSubject(ip)
}
/** One IPv6 customer owns a whole /64, so the last half says nothing about who it is. */
export function ipSubject(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^::ffff:/i, '')
  const [head = '', tail] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`
}
export async function enforceIp(scope: string, limit: number, windowSec: number) {
  const ip = await visitorIp()
  // Without a trusted proxy the address is unknown; one shared bucket would let a single visitor lock out everybody.
  if (ip) await enforce(scope, ip, limit, windowSec)
}
/**
 * Password guesses. Counted per visitor and account, so a stranger who knows an e-mail cannot lock its owner out;
 * the wide limit per account stops guessing from many addresses.
 */
export async function enforceLogin(account: string) {
  const ip = await visitorIp()
  if (!ip) return enforce('login', account, 8, 900)
  await enforce('login-ip', ip, 30, 900)
  await enforce('login', `${account}|${ip}`, 8, 900)
  await enforce('login-account', account, 100, 900)
}
