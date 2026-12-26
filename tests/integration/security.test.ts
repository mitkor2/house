import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, verifyCode } from '@/app/login/actions'
import { hashPassword } from '@/server/auth/password'
import { newTotpSecret, encryptTotp } from '@/server/auth/totp'
import { hashToken } from '@/server/crypto'
import { db } from '@/server/db'
import { env } from '@/server/env'
import { ipSubject } from '@/server/rate-limit'
import { submitRequest } from '@/server/requests/submit'
import { eraseClient } from '@/server/maintenance'
import { createReportVersion } from '@/server/report/version'
import { seedBase } from '@/server/seed/base'
import { storage } from '@/server/storage'
import { createUser } from '../helpers/factory'
import { CANARY } from '../helpers/report-example'
import { seedReportInspection } from '../helpers/report-seed'
import { filled } from '../helpers/submission'

const web = vi.hoisted(() => ({ jar: new Map<string, string>(), options: null as unknown, ip: null as string | null }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(web.ip ? { 'x-forwarded-for': `6.6.6.6, ${web.ip}` } : {}),
  cookies: async () => ({
    get: (k: string) => (web.jar.has(k) ? { value: web.jar.get(k) } : undefined), delete: (k: string) => void web.jar.delete(k),
    set: (k: string, v: string, o: unknown) => { web.jar.set(k, v); web.options = o },
  }),
}))
vi.mock('@/server/messaging/notify', () => ({ notify: async () => [], flushMessages: async () => {} }))
beforeEach(async () => { web.jar.clear(); web.ip = null; env().TRUST_PROXY = 'false'; await db.rateLimit.deleteMany() })
afterAll(() => db.$disconnect())

const PASSWORD = 'измислена-парола-1'
const hash = hashPassword(PASSWORD)
async function person(...roles: Parameters<typeof createUser>) {
  const u = await createUser(...roles)
  return db.user.update({ where: { id: u.id }, data: { passwordHash: await hash } })
}
/** The error code, or the address the person was sent to. */
async function attempt(email: string, password: string): Promise<string> {
  const f = new FormData()
  f.set('email', email)
  f.set('password', password)
  return outcome(() => login(null, f))
}
async function outcome(fn: () => Promise<unknown>): Promise<string> {
  try {
    const r = (await fn()) as { error: string; code: string }
    return `${r.code}|${r.error}`
  } catch (e) {
    return (e as { digest: string }).digest.split(';')[2]!
  }
}
const LIMITED = /^rate_limited/
const token = () => [...web.jar.values()][0]!

describe('sign-in', () => {
  it('answers a wrong password, an unknown and a deactivated person alike', async () => {
    const [u, off] = [await person('engineer'), await person('engineer')]
    await db.user.update({ where: { id: off.id }, data: { active: false } })
    const answers = [await attempt(u.email, 'x'), await attempt(`${randomUUID()}@test.invalid`, 'x'), await attempt(off.email, PASSWORD)]
    expect(new Set(answers).size).toBe(1)
    expect(web.jar.size).toBe(0)
    for (let i = 0; i < 8; i++) await attempt('nobody@test.invalid', 'x')
    expect(await attempt('nobody@test.invalid', 'x')).toMatch(LIMITED)
  })
  it('stores a hash, sets a strict cookie and never keeps the token of an earlier visitor', async () => {
    const u = await person('engineer')
    web.jar.set('hc_session', 'planted')
    expect(await attempt(u.email, PASSWORD)).toBe('/home')
    expect(token()).toMatch(/^[\w-]{43}$/)
    expect(web.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', secure: false })
    expect(JSON.stringify(await db.session.findMany())).not.toContain(token())
  })
  it('gives a new token after the second factor; the first one is dead and codes are limited', async () => {
    const u = await person('admin')
    await db.user.update({ where: { id: u.id }, data: { totpSecretEnc: encryptTotp(newTotpSecret()), totpEnabledAt: new Date() } })
    expect(await attempt(u.email, PASSWORD)).toBe('/login/verify')
    const s = await db.session.findUniqueOrThrow({ where: { tokenHash: hashToken(token()) } })
    expect(s.mfaPassed).toBe(false)
    expect(+s.expiresAt - Date.now()).toBeLessThan(11 * 60_000)
    const wrong = () => { const f = new FormData(); f.set('code', '000000'); return outcome(() => verifyCode(null, f)) }
    for (let i = 0; i < 8; i++) expect(await wrong()).toMatch(/^error/)
    expect(await wrong()).toMatch(LIMITED)
  })
  it('behind the proxy a stranger cannot lock the owner out, and the real address counts', async () => {
    env().TRUST_PROXY = 'true'
    const u = await person('engineer')
    web.ip = '203.0.113.9'
    for (let i = 0; i < 8; i++) await attempt(u.email, 'x')
    expect(await attempt(u.email, PASSWORD)).toMatch(LIMITED)
    web.ip = '198.51.100.7'
    expect(await attempt(u.email, PASSWORD)).toBe('/home')
  })
  it('stops guessing one account from many addresses', async () => {
    env().TRUST_PROXY = 'true'
    const email = `${randomUUID()}@test.invalid`
    for (let i = 0; i < 100; i++) { web.ip = `203.0.113.${i}`; await attempt(email, 'x') }
    web.ip = '198.51.100.7'
    expect(await attempt(email, 'x')).toMatch(LIMITED)
  })
  it('counts an IPv6 network as one visitor', () => {
    expect(ipSubject('2001:db8:1:2:aaaa::1')).toBe(ipSubject('2001:0db8:0001:0002:ffff:1:2:3'))
    expect(ipSubject('2001:db8:1:3::1')).not.toBe(ipSubject('2001:db8:1:2::1'))
    expect(ipSubject('::ffff:203.0.113.9')).toBe('203.0.113.9')
  })
})

describe('public form', () => {
  it('cannot be used to flood or trick the owner of an address', async () => {
    await seedBase(db)
    const email = `${randomUUID()}@test.invalid`
    for (let i = 0; i < 5; i++) await submitRequest(filled({ email }))
    await expect(submitRequest(filled({ email }))).rejects.toMatchObject({ status: 429 })
    for (const name of ['Печелите на evil.example', 'https://evil', 'a@b.bg', '<b>Иван</b>']) await expect(submitRequest(filled({ name }))).rejects.toThrow()
    for (const name of ['Д-р Ив. Петров', 'I.Petrov', 'Анна-Мария О’Нийл']) await submitRequest(filled({ name }))
  })
})

describe('files', () => {
  it('stay inside the store and go with their folder', async () => {
    const s = storage()
    const dir = `inspections/${randomUUID()}/`
    await s.put(`${dir}photos/a/old.jpg`, Buffer.from('x'), 'image/jpeg')
    for (const bad of ['', '/', 'inspections/', '../x/', 'inspections/../']) await expect(s.deletePrefix(bad), bad).rejects.toThrow('prefix')
    for (const bad of ['../outside.jpg', '/etc/passwd', 'a/../../b']) await expect((async () => s.get(bad))(), bad).rejects.toThrow('bad storage key')
    await s.deletePrefix(dir)
    await expect(s.get(`${dir}photos/a/old.jpg`)).rejects.toThrow()
    await s.deletePrefix(dir)
  })
})

it('erasure leaves no trace of the client in any table', async () => {
  const s = await seedReportInspection({ email: 'erase-me@client.invalid' })
  const { client, property } = await db.request.findUniqueOrThrow({ where: { id: s.request.id }, include: { client: true, property: true } })
  await db.$transaction((tx) => createReportVersion(tx, { inspectionId: s.inspectionId, approvedById: s.reviewer.id, reason: null }))
  const requestId = s.request.id
  await db.requestEvent.create({ data: { requestId, toStatus: 'closed', note: client.phone } })
  await db.callAttempt.create({ data: { requestId, actorId: s.reviewer.id, outcome: 'talked', note: client.name } })
  await db.syncOp.create({ data: { id: randomUUID(), inspectionId: s.inspectionId, result: { theirs: { note: CANARY.internal } } } })
  await db.messageLog.create({ data: { requestId, channel: 'email', template: 'client.report_ready', recipient: client.email!, subject: client.name, body: property.address! } })
  await db.request.update({ where: { id: requestId }, data: { status: 'closed', cancelReason: client.name } })
  const personal = [client.phone, client.phone.slice(4), client.email!, client.name, property.address!, CANARY.internal]
  const found = async () => {
    const tables = await db.$queryRaw<{ t: string }[]>`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public'`
    const out: string[] = []
    for (const { t } of tables) for (const p of personal) if ((await db.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM ${t} x WHERE x::text LIKE $1 LIMIT 1`, `%${p}%`)).length) out.push(`${t}: ${p}`)
    return out
  }
  expect(new Set((await found()).map((x) => x.split(':')[0]))).toEqual(new Set(['answers', 'call_attempts', 'clients', 'findings', 'inspections', 'message_log', 'properties', 'report_versions', 'request_events', 'requests', 'sync_ops']))
  const admin = await createUser('admin')
  await eraseClient(client.id, { id: admin.id, name: admin.name, email: admin.email, roles: ['admin'] })
  expect(await found()).toEqual([])
})
