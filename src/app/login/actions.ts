'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { audit } from '@/server/audit'
import { verifyPassword } from '@/server/auth/password'
import { createSession, destroySession, pendingSession } from '@/server/auth/session'
import { consumeTotp } from '@/server/auth/totp'
import { db } from '@/server/db'
import { action, AppError, type ActionResult } from '@/server/errors'
import { enforce, enforceIp } from '@/server/rate-limit'

type State = ActionResult | null

export async function login(_: State, form: FormData): Promise<State> {
  return action(async () => {
    const { email, password } = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(Object.fromEntries(form))
    const normalized = email.trim().toLowerCase()
    await enforceIp('login-ip', 30, 900)
    await enforce('login', normalized, 8, 900)
    const user = await db.user.findUnique({ where: { email: normalized }, include: { roles: true } })
    const ok = await verifyPassword(user?.active ? user.passwordHash : null, password)
    if (!ok || !user) throw new AppError(401, 'Грешен имейл или парола.')
    await destroySession()
    const needsMfa = user.totpEnabledAt !== null || user.roles.some((r) => r.role === 'admin')
    await createSession(user.id, !needsMfa)
    if (!needsMfa) {
      await audit({ actorId: user.id, action: 'auth.login', entity: 'user', entityId: user.id })
      redirect('/home')
    }
    redirect(user.totpEnabledAt ? '/login/verify' : '/login/enroll')
  })
}

export async function verifyCode(_: State, form: FormData): Promise<State> {
  return action(async () => {
    const s = await pendingSession()
    if (!s) redirect('/login')
    await enforce('totp', s.userId, 8, 900)
    if (!(await consumeTotp(s.userId, String(form.get('code') ?? '')))) throw new AppError(401, 'Кодът не е верен или е използван.')
    const enrolled = !s.user.totpEnabledAt
    if (enrolled) await db.user.update({ where: { id: s.userId }, data: { totpEnabledAt: new Date() } })
    // A fresh token after the second factor prevents session fixation.
    await destroySession()
    await createSession(s.userId, true)
    await audit({ actorId: s.userId, action: enrolled ? 'auth.mfa_enrolled' : 'auth.login', entity: 'user', entityId: s.userId })
    redirect('/home')
  })
}

export async function logout() {
  await destroySession()
  redirect('/login')
}
