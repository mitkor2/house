import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { approvals } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import { verifyPassword } from '@/server/auth/password'
import { currentChecklist, discardDraft, editDraft, openDraft, publishDraft } from '@/server/config/checklist'
import { saveSettings } from '@/server/config/general'
import { createPerson, resetPassword, resetSecondFactor, setPersonActive, updatePerson } from '@/server/config/people'
import { savePriceRules } from '@/server/config/prices'
import { deleteRecommendation, saveRecommendation } from '@/server/config/recommendations'
import { db } from '@/server/db'
import { seedBase } from '@/server/seed/base'
import { getSetting } from '@/server/settings'
import { createUser } from '../helpers/factory'

let admin: string
beforeAll(async () => { await seedBase(db); admin = (await createUser('admin')).id })
afterAll(() => db.$disconnect())
const lastAudit = () => db.auditLog.findFirstOrThrow({ orderBy: { id: 'desc' } })
const session = (userId: string) => db.session.create({ data: { userId, tokenHash: crypto.randomUUID(), mfaPassed: true, expiresAt: new Date(Date.now() + 1e6) } })
const sessions = (userId: string) => db.session.count({ where: { userId } })
const person = (over = {}) => ({ name: 'Измислен Човек', email: `${crypto.randomUUID()}@test.invalid`, phone: '', roles: ['engineer' as const], feeCents: 4242, ...over })

describe('checklist versions', () => {
  it('publishes a draft as a new version and never changes a published one', async () => {
    const v1 = (await currentChecklist())!
    const before = JSON.stringify(v1.content)
    const [a, b] = await Promise.all([openDraft(admin), openDraft(admin)])
    expect(a).toBe(b)
    await expect(publishDraft(admin, a, 'Без промяна')).rejects.toMatchObject({ code: 'no_changes' })
    // Parallel edits must both survive.
    await Promise.all([
      editDraft(admin, a, { op: 'approve', kind: 'item', key: 'no_mold', approved: true }),
      editDraft(admin, a, { op: 'approve', kind: 'item', key: 'tiles_ok', approved: true }),
    ])
    expect((await currentChecklist())!.id).toBe(v1.id)
    await publishDraft(admin, a, 'Втора версия')
    const v2 = (await currentChecklist())!
    expect(v2.id).toBe(a)
    expect(v2.version).toBeGreaterThan(v1.version)
    const on = approvals(parseChecklist(v2.content)).filter((x) => x.approved).map((x) => x.key)
    expect(on).toEqual(expect.arrayContaining(['no_mold', 'tiles_ok']))
    for (const id of [v1.id, v2.id]) {
      await expect(editDraft(admin, id, { op: 'approve', kind: 'item', key: 'no_mold', approved: false })).rejects.toMatchObject({ code: 'published' })
      await expect(discardDraft(admin, id)).rejects.toMatchObject({ code: 'published' })
      await expect(db.checklistVersion.update({ where: { id }, data: { label: 'x' } })).rejects.toThrow()
    }
    expect(JSON.stringify((await db.checklistVersion.findUniqueOrThrow({ where: { id: v1.id } })).content)).toBe(before)
    expect(await lastAudit()).toMatchObject({ action: 'checklist.publish', actorId: admin })
  })
  it('discards a draft', async () => {
    const id = await openDraft(admin)
    await discardDraft(admin, id)
    expect(await db.checklistVersion.count({ where: { publishedAt: null } })).toBe(0)
  })
})
describe('people', () => {
  it('creates a person with a one-time password and keeps names out of the audit log', async () => {
    const p = person()
    const { id, password } = await createPerson(admin, p)
    const u = await db.user.findUniqueOrThrow({ where: { id } })
    expect(await verifyPassword(u.passwordHash, password)).toBe(true)
    const log = JSON.stringify((await lastAudit()).details)
    for (const x of [p.name, p.email, password, '4242']) expect(log).not.toContain(x)
    await expect(createPerson(admin, p)).rejects.toMatchObject({ code: 'email_taken' })
  })
  it('ends sessions on role change, new password, new second factor and deactivation', async () => {
    const { id } = await createPerson(admin, person())
    const u = await db.user.findUniqueOrThrow({ where: { id } })
    const value = person({ email: u.email })
    await session(id)
    await updatePerson(admin, id, { ...value, phone: '0888 111 222' })
    expect(await sessions(id)).toBe(1)
    expect((await lastAudit()).details).toEqual({ fields: ['phone'] })
    for (const change of [
      () => updatePerson(admin, id, { ...value, roles: ['admin'] }),
      () => resetPassword(admin, id),
      () => resetSecondFactor(admin, id),
      () => setPersonActive(admin, id, false),
    ]) {
      await session(id)
      await change()
      expect(await sessions(id)).toBe(0)
    }
  })
  it('gives everybody the right to inspect and review, and an admin the office as well', async () => {
    const rolesOf = async (id: string) => (await db.role.findMany({ where: { userId: id } })).map((r) => r.role).sort()
    const { id } = await createPerson(admin, person({ roles: ['reviewer'] }))
    expect(await rolesOf(id)).toEqual(['engineer', 'reviewer'])
    const chief = await createPerson(admin, person({ roles: ['admin'] }))
    expect(await rolesOf(chief.id)).toEqual(['admin', 'engineer', 'reviewer'])
  })
  it('keeps the last active admin, even when two admins remove each other at once', async () => {
    await db.user.updateMany({ where: { id: { not: admin }, roles: { some: { role: 'admin' } } }, data: { active: false } })
    const me = await db.user.findUniqueOrThrow({ where: { id: admin } })
    await expect(setPersonActive(admin, admin, false)).rejects.toMatchObject({ code: 'last_admin' })
    await expect(updatePerson(admin, admin, person({ email: me.email }))).rejects.toMatchObject({ code: 'last_admin' })
    const other = await createUser('admin')
    const r = await Promise.allSettled([setPersonActive(admin, other.id, false), setPersonActive(other.id, admin, false)])
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    await db.user.update({ where: { id: admin }, data: { active: true } })
  })
})
describe('prices, settings and recommendations', () => {
  it('refuses overlapping price bands', async () => {
    const { id } = await db.package.findUniqueOrThrow({ where: { level: 'basic' } })
    const row = (areaOverDm2: number | null, areaUpToDm2: number | null) => ({ propertyType: 'house' as const, areaOverDm2, areaUpToDm2, netCents: 100 })
    await expect(savePriceRules(admin, id, [row(null, 15_000), row(14_000, null)])).rejects.toMatchObject({ status: 422 })
    await expect(savePriceRules(admin, id, [row(null, null), row(null, null)])).rejects.toMatchObject({ status: 422 })
    await savePriceRules(admin, id, [row(null, 15_000), row(15_000, null)])
    await savePriceRules(admin, id, [])
  })
  it('records only the names of changed settings', async () => {
    const n = await db.auditLog.count()
    await saveSettings(admin, { travelMinutes: 30, vatRateBp: 2000 })
    expect(await getSetting('travelMinutes')).toBe(30)
    expect(await db.auditLog.count()).toBe(n + 1)
    expect(await lastAudit()).toMatchObject({ action: 'setting.update', entityId: 'travelMinutes', details: {} })
    await saveSettings(admin, { retentionMonths: 24 })
    await saveSettings(admin, { retentionMonths: null })
    expect(await getSetting('retentionMonths')).toBeNull()
  })
  it('edits the recommendation library and refuses forbidden words', async () => {
    const v = { matchKey: 'no_mold', title: 'Влага', text: 'Потърсете причината.', specialist: '', due: '' as const, active: true }
    await saveRecommendation(admin, null, v)
    const r = await db.recommendationTemplate.findFirstOrThrow({ where: { title: 'Влага' } })
    await saveRecommendation(admin, r.id, { ...v, due: 'before_signing' })
    expect((await lastAudit()).details).toEqual({ fields: ['due'] })
    await expect(saveRecommendation(admin, r.id, { ...v, text: 'Гарантираме, че е сухо.' })).rejects.toThrow()
    await deleteRecommendation(admin, r.id)
    expect(await db.recommendationTemplate.count({ where: { id: r.id } })).toBe(0)
  })
})
