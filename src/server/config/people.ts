import 'server-only'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { normalizePhone } from '@/domain/phone'
import { fullRoles } from '@/domain/workflow'
import { audit } from '../audit'
import { hashPassword } from '../auth/password'
import { db, violates, type Tx } from '../db'
import { AppError, notFound } from '../errors'
import { changedFields } from './common'

export const personSchema = z.object({
  name: z.string().trim().min(2, 'Напишете име.').max(120),
  email: z.string().trim().toLowerCase().pipe(z.email('Проверете имейла.').max(200)),
  phone: z.string().trim().max(40).transform((s, ctx) => {
    if (!s) return null
    const p = normalizePhone(s)
    if (!p) ctx.addIssue({ code: 'custom', message: 'Проверете телефона.' })
    return p
  }),
  roles: z.array(z.enum(['admin', 'engineer', 'reviewer'])).min(1, 'Изберете роля.').transform(fullRoles),
  /** INTERNAL money. Admin only. */
  feeCents: z.number().int().min(0).max(100_000_000).nullable(),
})
type PersonInput = z.input<typeof personSchema>

/** No look-alike characters; about 78 bits. */
export function temporaryPassword(): string {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join('')).join('-')
}

/** Serialises every change of access, so two admins cannot remove each other at the same moment. */
const lockPeople = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hc.people'))`
async function assertAdminRemains(tx: Tx) {
  if ((await tx.user.count({ where: { active: true, roles: { some: { role: 'admin' } } } })) === 0)
    throw new AppError(409, 'Това е последният активен админ. Първо дайте тази роля на друг човек.', 'last_admin')
}
const endSessions = (tx: Tx, userId: string) => tx.session.deleteMany({ where: { userId } })
const emailTaken = (e: unknown): never => {
  throw violates(e, 'users_email_key') || violates(e, 'email') && (e as { code?: string }).code === 'P2002' ? new AppError(409, 'Вече има човек с този имейл.', 'email_taken') : e
}

/** Returns the temporary password. It is shown once and stored only as a hash. */
export async function createPerson(actorId: string, raw: PersonInput): Promise<{ id: string; password: string }> {
  const { roles, ...d } = personSchema.parse(raw)
  const password = temporaryPassword()
  const passwordHash = await hashPassword(password)
  const id = await db.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { ...d, passwordHash, mustChangePassword: true, roles: { create: roles.map((role) => ({ role })) } }, select: { id: true } })
    await audit({ actorId, action: 'user.create', entity: 'user', entityId: u.id, details: { roles } }, tx)
    return u.id
  }).catch(emailTaken)
  return { id, password }
}

export async function updatePerson(actorId: string, id: string, raw: PersonInput) {
  const { roles, ...d } = personSchema.parse(raw)
  await db.$transaction(async (tx) => {
    await lockPeople(tx)
    const u = await tx.user.findUnique({ where: { id }, select: { name: true, email: true, phone: true, feeCents: true, roles: { select: { role: true } } } })
    if (!u) throw notFound()
    const had = u.roles.map((r) => r.role).sort()
    const wants = roles.sort()
    const rolesChanged = had.join() !== wants.join()
    await tx.user.update({ where: { id }, data: d })
    if (rolesChanged) {
      await tx.role.deleteMany({ where: { userId: id } })
      await tx.role.createMany({ data: wants.map((role) => ({ userId: id, role })) })
      await assertAdminRemains(tx)
      await endSessions(tx, id)
    }
    const { roles: _r, ...before } = u
    const fields = [...changedFields(before, d), ...(rolesChanged ? ['roles'] : [])]
    if (fields.length) await audit({ actorId, action: 'user.update', entity: 'user', entityId: id, details: { fields } }, tx)
  }).catch(emailTaken)
}

export async function setPersonActive(actorId: string, id: string, active: boolean) {
  await db.$transaction(async (tx) => {
    await lockPeople(tx)
    if (!(await tx.user.updateMany({ where: { id }, data: { active } })).count) throw notFound()
    if (!active) {
      await assertAdminRemains(tx)
      await endSessions(tx, id)
    }
    await audit({ actorId, action: active ? 'user.activate' : 'user.deactivate', entity: 'user', entityId: id }, tx)
  })
}
export async function resetPassword(actorId: string, id: string): Promise<string> {
  const password = temporaryPassword()
  const passwordHash = await hashPassword(password)
  await db.$transaction(async (tx) => {
    if (!(await tx.user.updateMany({ where: { id }, data: { passwordHash, mustChangePassword: true } })).count) throw notFound()
    await endSessions(tx, id)
    await audit({ actorId, action: 'user.password_reset', entity: 'user', entityId: id }, tx)
  })
  return password
}
/** The person enrols a new authenticator at the next sign-in. */
export async function resetSecondFactor(actorId: string, id: string) {
  await db.$transaction(async (tx) => {
    if (!(await tx.user.updateMany({ where: { id }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null } })).count) throw notFound()
    await endSessions(tx, id)
    await audit({ actorId, action: 'user.mfa_reset', entity: 'user', entityId: id }, tx)
  })
}
