import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/server/db'
import { myVisits, openInspection, ownsInspection } from '@/server/inspections/visits'
import { updateDetails } from '@/server/requests/update'
import { seedBase } from '@/server/seed/base'
import { createRequest, createUser } from '../helpers/factory'

/** Far future and random, so visits of other tests never overlap. */
async function visit(engineerId: string) {
  const r = await createRequest()
  const startsAt = new Date(Date.UTC(2090, 0, 1) + Math.floor(Math.random() * 3e5) * 86_400_00)
  const endsAt = new Date(startsAt.getTime() + 3_600_000)
  await db.request.update({ where: { id: r.id }, data: { status: 'scheduled', engineerFeeCents: 7777, internalNote: 'ТАЙНА', grossCents: 18_000 } })
  await db.appointment.create({ data: { requestId: r.id, engineerId, startsAt, endsAt, blockedUntil: endsAt, createdById: engineerId } })
  return r
}
describe('engineer visits', () => {
  let me: string, other: string
  beforeAll(async () => {
    me = (await createUser('engineer')).id
    other = (await createUser('engineer')).id
    if (!(await db.checklistVersion.count({ where: { publishedAt: { not: null } } }))) await db.checklistVersion.create({ data: { label: 'test', content: {}, publishedAt: new Date() } })
  })
  afterAll(() => db.$disconnect())

  it('lists only own visits, without money or internal notes', async () => {
    const mine = await visit(me)
    const theirs = await visit(other)
    const { open } = await myVisits(me)
    expect(open.map((v) => v.request.id)).toContain(mine.id)
    expect(open.map((v) => v.request.id)).not.toContain(theirs.id)
    expect(JSON.stringify(open)).not.toMatch(/7777|18000|ТАЙНА|[cC]ents|internalNote/)
  })
  it('opens an inspection once, also when tapped twice, and only for its engineer', async () => {
    const r = await visit(me)
    await expect(openInspection(other, r.id)).rejects.toMatchObject({ status: 404 })
    const [a, b] = await Promise.all([openInspection(me, r.id), openInspection(me, r.id)])
    expect(a).toBe(b)
    expect(await ownsInspection(me, a)).toBe(true)
    expect(await ownsInspection(other, a)).toBe(false)
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('scheduled')
    await expect(openInspection(me, randomUUID())).rejects.toMatchObject({ status: 404 })
  })
  it('takes over what the admin changes after it was opened ahead, until the engineer confirms the property', async () => {
    await seedBase(db)
    const admin = { id: (await createUser('admin')).id, roles: ['admin' as const] }
    const pack = async (level: 'basic' | 'full') => (await db.package.findUniqueOrThrow({ where: { level } })).id
    const r = await visit(me)
    const id = await openInspection(me, r.id)
    const load = () => db.inspection.findUniqueOrThrow({ where: { id }, select: { packageLevel: true, context: true } })
    await updateDetails({ requestId: r.id, input: { packageId: await pack('full'), hasGas: true, floor: '7' }, actor: admin })
    expect(await load()).toMatchObject({ packageLevel: 'full', context: { hasGas: true, floor: 7 } })
    await updateDetails({ requestId: r.id, input: { packageId: null }, actor: admin })
    expect(await load()).toMatchObject({ packageLevel: 'detailed' })
    await db.inspection.update({ where: { id }, data: { setupConfirmedAt: new Date() } })
    await updateDetails({ requestId: r.id, input: { hasGas: false }, actor: admin })
    expect(await load()).toMatchObject({ context: { hasGas: true } })
  })
  it('follows the visit to another engineer before work has started', async () => {
    const r = await visit(me)
    const id = await openInspection(me, r.id)
    await db.appointment.updateMany({ where: { requestId: r.id }, data: { engineerId: other } })
    expect(await openInspection(other, r.id)).toBe(id)
    expect(await ownsInspection(me, id)).toBe(false)
  })
})
