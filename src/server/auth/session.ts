import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import type { Role } from '@/domain/workflow'
import { hashToken, newToken } from '../crypto'
import { db } from '../db'
import { env } from '../env'
import { AppError, forbidden } from '../errors'

const TTL_MS = 14 * 24 * 3600_000
const PENDING_TTL_MS = 10 * 60_000
const secure = () => env().APP_URL.startsWith('https://')
const cookieName = () => (secure() ? '__Host-hc_session' : 'hc_session')

export type SessionUser = { id: string; name: string; email: string; roles: Role[] }
type CurrentUser = SessionUser & { mustChangePassword: boolean }

export async function createSession(userId: string, mfaPassed: boolean) {
  const token = newToken()
  const expiresAt = new Date(Date.now() + (mfaPassed ? TTL_MS : PENDING_TTL_MS))
  await db.session.create({ data: { tokenHash: hashToken(token), userId, mfaPassed, expiresAt } })
  ;(await cookies()).set(cookieName(), token, { httpOnly: true, sameSite: 'lax', secure: secure(), path: '/', expires: expiresAt })
}

async function load() {
  const token = (await cookies()).get(cookieName())?.value
  if (!token) return null
  const s = await db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { roles: true } } } })
  return s && s.expiresAt > new Date() && s.user.active ? s : null
}

/** Password accepted, second factor still missing. */
export async function pendingSession() {
  const s = await load()
  return s && !s.mfaPassed ? s : null
}
export async function destroySession() {
  const jar = await cookies()
  const token = jar.get(cookieName())?.value
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } })
  jar.delete(cookieName())
}

export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const s = await load()
  if (!s?.mfaPassed) return null
  const roles = s.user.roles.map((r) => r.role)
  // An admin who has not enrolled a second factor holds no rights yet.
  if (roles.includes('admin') && !s.user.totpEnabledAt) return null
  return { id: s.user.id, name: s.user.name, email: s.user.email, roles, mustChangePassword: s.user.mustChangePassword }
})

const hasAny = (u: SessionUser, roles: Role[]) => u.roles.includes('admin') || roles.some((r) => u.roles.includes(r))

/** For pages: redirects to login. Admin always passes; pass [] for "any signed-in user". */
export async function requirePage(...roles: Role[]): Promise<SessionUser> {
  const u = await currentUser()
  if (!u) redirect('/login')
  if (u.mustChangePassword) redirect('/password')
  if (roles.length && !hasAny(u, roles)) redirect('/home')
  return u
}
/** For actions and route handlers: throws AppError. */
export async function requireUser(...roles: Role[]): Promise<SessionUser> {
  const u = await currentUser()
  if (!u) throw new AppError(401, 'Влезте отново в профила си.', 'unauthenticated')
  if (u.mustChangePassword) throw forbidden('Първо сменете временната парола.')
  if (roles.length && !hasAny(u, roles)) throw forbidden()
  return u
}
