import { beforeEach, expect, it } from 'vitest'
import { db } from '@/server/db'
import { DEMO_PASSWORD, seedDemoUsers } from '@/server/seed/demo'
import { seedBase } from '../../src/server/seed/base'
import { call } from './bridge'

beforeEach(() => call('reset'))
/** Everything a fresh installation holds, without ids and times. */
async function installed() {
  const packages = await db.package.findMany({ orderBy: { sortOrder: 'asc' }, include: { priceRules: { orderBy: [{ propertyType: 'asc' }, { areaOverDm2: 'asc' }] } } })
  const versions = await db.checklistVersion.findMany()
  const recommendations = await db.recommendationTemplate.findMany()
  const users = await db.user.findMany({ orderBy: { email: 'asc' }, select: { email: true, name: true, feeCents: true, active: true, mustChangePassword: true, roles: { select: { role: true }, orderBy: { role: 'asc' } } } })
  const plain: { packages?: unknown[]; versions?: unknown[]; recommendations?: unknown[] } = JSON.parse(JSON.stringify({ packages, versions: versions.map((v) => ({ ...v, publishedAt: !!v.publishedAt })), recommendations }, (k, v: unknown) => (['id', 'packageId', 'createdAt', 'updatedAt'].includes(k) ? undefined : v)))
  plain.recommendations!.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  return { ...plain, users }
}

it('a new installation gets the same data from PHP as from TypeScript, and no people', async () => {
  await seedBase(db as never)
  const expected = await installed()
  await call('reset')
  await call('server/seed/base.seedBase')
  const got = await installed()
  expect(got).toEqual(expected)
  expect(got.users).toEqual([])
  // Again: edits stay, nothing is doubled.
  await db.package.updateMany({ where: { level: 'basic' }, data: { name: 'Променено' } })
  await call('server/seed/base.seedBase')
  expect((await installed()).recommendations).toHaveLength(expected.recommendations!.length)
  expect(await db.package.count({ where: { name: 'Променено' } })).toBe(1)
})
it('demo people are the same', async () => {
  await seedDemoUsers(db as never)
  const expected = await installed()
  await call('reset')
  await call('server/seed/demo.seedDemoUsers')
  expect(await installed()).toEqual(expected)
  const u = await db.user.findFirstOrThrow()
  expect(await call('server/auth/password.verifyPassword', u.passwordHash, DEMO_PASSWORD)).toBe(true)
})
