'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { audit } from '@/server/audit'
import { hashPassword, verifyPassword } from '@/server/auth/password'
import { createSession, currentUser, destroySession } from '@/server/auth/session'
import { db } from '@/server/db'
import { action, AppError, type ActionResult } from '@/server/errors'
import { enforce } from '@/server/rate-limit'

const schema = z.object({ current: z.string().max(200), next: z.string().min(12, 'Поне 12 знака.').max(200), repeat: z.string().max(200) })
  .refine((d) => d.next === d.repeat, { path: ['repeat'], message: 'Двете пароли не съвпадат.' })
  .refine((d) => d.next !== d.current, { path: ['next'], message: 'Изберете нова парола.' })

/** Ends every other session of this person. */
export async function changePassword(_: ActionResult | null, form: FormData): Promise<ActionResult | null> {
  return action(async () => {
    const user = await currentUser()
    if (!user) redirect('/login')
    const d = schema.parse(Object.fromEntries(form))
    await enforce('password', user.id, 8, 900)
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } })
    if (!(await verifyPassword(passwordHash, d.current))) throw new AppError(401, 'Сегашната парола не е вярна.')
    const next = await hashPassword(d.next)
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: next, mustChangePassword: false } })
      await tx.session.deleteMany({ where: { userId: user.id } })
      await audit({ actorId: user.id, action: 'auth.password_changed', entity: 'user', entityId: user.id }, tx)
    })
    await destroySession()
    await createSession(user.id, true)
    redirect('/home')
  })
}
