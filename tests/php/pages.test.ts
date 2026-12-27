import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createSession } from '@/server/auth/session'
import { db } from '@/server/db'
import { createUser } from '../helpers/factory'
import { browser, call } from './bridge'

/** Asks for a page the way a browser does. @returns the address it is sent to, or the status */
async function open(path: string): Promise<string> {
  const r = (await call('http', 'GET', path, {}, {}, '')) as { status: number; headers: Record<string, string> }
  return r.headers.Location ?? String(r.status)
}
/** Patterns are read from the source: a new page is covered as soon as it exists. */
const patterns = readdirSync('php/src/pages').flatMap((f) => {
  const src = readFileSync(`php/src/pages/${f}`, 'utf8')
  const base = /\$base = '([^']+)'/.exec(src)?.[1] ?? ''
  return [...src.matchAll(/^\s*(?:'(\/[^']*)'|"(\$base[^"]*)"|(\$base)) => /gm)].map((m) => m[1] ?? (m[2] ?? m[3])!.replace('$base', base))
})
const staff = patterns.filter((p) => /^\/(admin|engineer|review|home)(\/|$)/.test(p))
/** The preview is open to every signed-in person; the record itself is then checked. */
const roleOf = (p: string) => (/^\/home|\/preview$/.test(p) ? null : p.startsWith('/engineer') ? 'engineer' : p.startsWith('/review') ? 'reviewer' : 'admin')
const real = (p: string) => p.replace(/\[\w+\]/g, () => randomUUID())
async function signIn(roles: Parameters<typeof createUser>, more: { mfa?: boolean; temporary?: boolean; totp?: boolean } = {}) {
  const u = await createUser(...roles)
  await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: more.totp === false ? null : new Date(), mustChangePassword: !!more.temporary } })
  browser.cookies = {}
  await createSession(u.id, more.mfa ?? true)
}

it('staff pages send away everybody without the right', async () => {
  expect(staff.length).toBeGreaterThan(12)
  browser.cookies = {}
  for (const p of staff) expect(await open(real(p)), p).toBe('/login')
  await signIn(['admin', 'engineer', 'reviewer'], { mfa: false })
  for (const p of staff) expect(await open(real(p)), p).toBe('/login')
  await signIn(['admin'], { totp: false })
  for (const p of staff) expect(await open(real(p)), p).toBe('/login')
  await signIn(['admin', 'engineer', 'reviewer'], { temporary: true })
  for (const p of staff) expect(await open(real(p)), p).toBe('/password')
  for (const role of ['engineer', 'reviewer'] as const) {
    await signIn([role])
    for (const p of staff) if (roleOf(p) && roleOf(p) !== role) expect(await open(real(p)), `${role} ${p}`).toBe('/home')
  }
})
it('the pages between password and second factor answer only a pending session', async () => {
  browser.cookies = {}
  for (const p of ['/login/enroll', '/login/verify', '/password']) expect(await open(p), p).toBe('/login')
  await signIn(['admin'], { mfa: false, totp: false })
  expect(await open('/login/enroll')).toBe('200')
  expect(await open('/login/verify')).toBe('/login/enroll')
  await signIn(['admin'], { mfa: false })
  // The secret must never be shown again once it is in use.
  expect(await open('/login/enroll')).toBe('/login/verify')
  await signIn(['admin'])
  expect(await open('/login/enroll')).toBe('/login')
  expect(await open('/login')).toBe('/home')
})
it('a pending session tells the browser nothing about the stored secrets', async () => {
  await signIn(['admin'], { mfa: false })
  const { body } = (await call('http', 'GET', '/login/verify', {}, {}, '')) as { body: string }
  const html = Buffer.from(body, 'base64').toString()
  expect(html).toContain('pendingSession')
  expect(html).not.toMatch(/argon2|passwordHash|totpSecretEnc|test\.invalid/)
})
