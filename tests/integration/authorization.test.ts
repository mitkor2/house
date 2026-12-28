import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { RoleName } from '@/generated/prisma/client'
import { createSession, currentUser } from '@/server/auth/session'
import { hashToken } from '@/server/crypto'
import { db } from '@/server/db'
import { env } from '@/server/env'
import { createUser } from '../helpers/factory'

const jar = vi.hoisted(() => new Map<string, string>())
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const SRC = path.resolve('src')
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('generated')).sort()
const text = (f: string) => readFileSync(path.join(SRC, f), 'utf8')
const load = (f: string) => import(/* @vite-ignore */ path.join(SRC, f)) as Promise<Record<string, unknown>>

/**
 * Who may call what. A new page, route or file with server actions must be added here on purpose, otherwise this test fails.
 * 'any' = every signed-in person, the record itself is then checked. A list of names = exports open to visitors.
 */
type Rule = RoleName | 'any' | { open: string[]; rest?: RoleName | 'any' }
const ACTIONS: Record<string, Rule> = {
  'app/(site)/zayavi/actions.ts': { open: ['submit'] },
  'app/admin/clients/[id]/actions.ts': 'admin',
  'app/admin/partners/actions.ts': 'admin',
  'app/admin/reports/actions.ts': 'admin',
  'app/admin/requests/[id]/actions.ts': 'admin',
  'app/admin/requests/new/actions.ts': 'admin',
  'app/admin/settings/actions.ts': 'admin',
  'app/engineer/actions.ts': 'engineer',
  'app/engineer/inspections/[id]/findings/actions.ts': 'engineer',
  'app/login/actions.ts': { open: ['login', 'verifyCode', 'logout'] },
  'app/password/actions.ts': { open: ['changePassword'] },
  'app/r/[token]/actions.ts': { open: ['createShareAction', 'revokeShareAction'] },
  'app/review/[inspectionId]/actions.ts': 'admin',
  'server/scheduling/actions.ts': 'admin',
}
const ROUTES: Record<string, Rule> = {
  'app/admin/clients/[id]/export/route.ts': 'admin',
  'app/admin/reports/[inspectionId]/draft/[format]/route.ts': 'any',
  'app/admin/reports/[inspectionId]/v/[version]/[format]/route.ts': 'any',
  'app/api/admin/requests/recent/route.ts': 'admin',
  'app/api/files/route.ts': { open: ['GET'] },
  'app/api/health/route.ts': { open: ['GET', 'dynamic'] },
  'app/api/inspections/[id]/photos/[photoId]/route.ts': 'any',
  'app/api/inspections/[id]/photos/route.ts': 'engineer',
  'app/api/inspections/[id]/route.ts': 'engineer',
  'app/api/inspections/[id]/sync/route.ts': 'engineer',
  'app/r/[token]/pdf/route.ts': { open: ['GET'] },
  'app/r/[token]/photo/[photoId]/route.ts': { open: ['GET'] },
}
const PUBLIC_PAGES = [
  'app/(site)/obshti-uslovia/page.tsx', 'app/(site)/page.tsx', 'app/(site)/poveritelnost/page.tsx', 'app/(site)/primeren-doklad/page.tsx', 'app/(site)/zayavi/page.tsx',
  'app/dev/onsite/page.tsx', 'app/login/enroll/page.tsx', 'app/login/page.tsx', 'app/login/verify/page.tsx', 'app/password/page.tsx', 'app/r/[token]/page.tsx', 'app/z/[token]/page.tsx',
]
const PAGE_ROLE: [RegExp, string][] = [
  [/^app\/admin\/reports\/\[inspectionId\]\/preview\//, "requirePage()"], [/^app\/home\//, 'requirePage()'],
  [/^app\/admin\//, "requirePage('admin')"], [/^app\/engineer\//, "requirePage('engineer')"], [/^app\/review\//, "requirePage('admin')"],
]

const signIn = async (o: { roles: RoleName[]; mfa?: boolean; totp?: boolean; temporary?: boolean; active?: boolean; expired?: boolean }) => {
  const u = await createUser(...o.roles)
  await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: o.totp === false ? null : new Date(), mustChangePassword: o.temporary ?? false, active: o.active ?? true } })
  jar.clear()
  await createSession(u.id, o.mfa ?? true)
  if (o.expired) await db.session.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
  return u.id
}
const request = (method: string) => new Request(`${env().APP_URL}/x`, { method, headers: { Origin: new URL(env().APP_URL).origin }, ...(method === 'GET' ? {} : { body: '{}' }) })
/** Calls an action or a handler with nothing useful and returns the error code. */
async function code(fn: unknown, name: string): Promise<string> {
  const params = { params: Promise.resolve({ id: randomUUID(), inspectionId: randomUUID(), photoId: randomUUID(), version: '1', format: 'pdf' }) }
  const out: unknown = /^(GET|POST|PUT|PATCH|DELETE)$/.test(name)
    ? await ((await (fn as (r: Request, c: unknown) => Promise<Response>)(request(name), params)).json())
    : await (fn as (...a: unknown[]) => Promise<unknown>)(randomUUID(), randomUUID(), randomUUID(), new FormData())
  return (out as { code?: string }).code ?? 'ALLOWED'
}
async function guarded(rules: Record<string, Rule>) {
  const out: { file: string; name: string; fn: unknown; role: RoleName | 'any' }[] = []
  for (const [file, rule] of Object.entries(rules))
    for (const [name, fn] of Object.entries(await load(file))) {
      if (typeof rule === 'object' && rule.open.includes(name)) continue
      const role = typeof rule === 'object' ? rule.rest : rule
      expect(role, `${file}: ${name} is new; decide who may call it`).toBeDefined()
      out.push({ file, name, fn, role: role! })
    }
  return out
}
let all: Awaited<ReturnType<typeof guarded>>
beforeAll(async () => { all = [...(await guarded(ACTIONS)), ...(await guarded(ROUTES))] })
afterAll(() => db.$disconnect())

describe('every entry point is known', () => {
  it('server actions', () => {
    const isAction = (f: string) => /^\s*['"]use server['"]/m.test(text(f))
    expect(files.filter(isAction)).toEqual(Object.keys(ACTIONS).sort())
    // An action hidden inside a component would escape the checks below.
    for (const f of files.filter(isAction)) expect(text(f).trimStart(), f).toMatch(/^['"]use server['"]/)
  })
  it('route handlers', () => expect(files.filter((f) => /^app\/(.*\/)?route\.tsx?$/.test(f))).toEqual(Object.keys(ROUTES).sort()))
  it('pages', () => {
    for (const f of files.filter((x) => /^app\/(.*\/)?page\.tsx$/.test(x))) {
      if (PUBLIC_PAGES.includes(f)) continue
      const role = PAGE_ROLE.find(([re]) => re.test(f))?.[1]
      expect(role, `${f} is new; decide who may open it`).toBeDefined()
      expect(text(f), f).toContain(`await ${role}`)
    }
  })
  it('state-changing handlers refuse another origin and a missing one', async () => {
    await signIn({ roles: ['engineer'] })
    for (const f of Object.keys(ROUTES)) {
      const m = await load(f)
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'].filter((x) => x in m))
        for (const origin of ['https://evil.invalid', 'null', undefined]) {
          const res = await (m[method] as (r: Request, c: unknown) => Promise<Response>)(new Request(`${env().APP_URL}/x`, { method, body: '{}', headers: origin ? { Origin: origin } : {} }), { params: Promise.resolve({ id: randomUUID() }) })
          expect(res.status, `${f} ${method} ${origin}`).toBe(403)
        }
    }
  })
})

describe('nobody passes without the right', () => {
  const nothing: [string, Parameters<typeof signIn>[0] | null, string][] = [
    ['anonymous', null, 'unauthenticated'],
    ['second factor missing', { roles: ['admin', 'engineer', 'reviewer'], mfa: false }, 'unauthenticated'],
    ['admin who never enrolled', { roles: ['admin'], totp: false }, 'unauthenticated'],
    ['deactivated', { roles: ['admin', 'engineer'], active: false }, 'unauthenticated'],
    ['expired session', { roles: ['admin', 'engineer'], expired: true }, 'unauthenticated'],
    ['temporary password', { roles: ['admin', 'engineer', 'reviewer'], temporary: true }, 'forbidden'],
  ]
  it.each(nothing)('%s', async (_name, who, expected) => {
    if (who) await signIn(who)
    else jar.clear()
    for (const { file, name, fn } of all) expect(await code(fn, name), `${file}: ${name}`).toBe(expected)
  })
  it.each([[['engineer']], [['reviewer']], [['engineer', 'reviewer']], [[]]] as [RoleName[]][])('roles %j reach only their own actions', async (roles) => {
    await signIn({ roles })
    for (const { file, name, fn, role } of all) {
      const result = await code(fn, name)
      if (role === 'any' || roles.includes(role)) expect(result, `${file}: ${name}`).not.toMatch(/ALLOWED|unauthenticated/)
      else expect(result, `${file}: ${name}`).toBe('forbidden')
    }
  })
  it('a role or an account taken away stops working at once', async () => {
    const id = await signIn({ roles: ['admin'] })
    const recent = all.find((x) => x.file.includes('requests/recent'))!
    expect(await code(recent.fn, 'GET')).toBe('ALLOWED')
    await db.role.deleteMany({ where: { userId: id } })
    expect(await code(recent.fn, 'GET')).toBe('forbidden')
    await db.role.create({ data: { userId: id, role: 'admin' } })
    await db.user.update({ where: { id }, data: { active: false } })
    expect(await code(recent.fn, 'GET')).toBe('unauthenticated')
  })
  it('signing out kills the token itself, not only the cookie', async () => {
    await signIn({ roles: ['engineer'] })
    const [[name, token]] = [...jar] as [[string, string]]
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(await db.session.count({ where: { tokenHash: hashToken(token) } })).toBe(1)
    const { logout } = (await load('app/login/actions.ts')) as { logout: () => Promise<void> }
    await expect(logout()).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT') })
    jar.set(name, token)
    expect(await currentUser()).toBeNull()
  })
})
