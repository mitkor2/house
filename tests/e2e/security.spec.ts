import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'

type Case = { inspectionId: string; requestId: string; clientId: string; partnerId: string; photoId: string; track: string; token: string; share: string; owner: string; reviewer: string; engineerId: string }
type Seed = { open: Case; sent: Case; checklistId: string; people: Record<'admin' | 'stranger' | 'noSecondFactor' | 'neverEnrolled' | 'temporary', string>; secrets: string[]; notes: string[] }
let s: Seed
/** The hosting copy: load .data/php-<port>/env.sh before the run. */
const PHP = !!process.env.HC_TEST_URL
test.beforeAll(() => {
  const out = execFileSync(...(PHP ? ['node', ['scripts/php-run.mjs', 'tests/e2e/seed-security.ts']] : ['npx', ['tsx', '--conditions=react-server', 'tests/e2e/seed-security.ts']]) as [string, string[]], { encoding: 'utf8' })
  s = JSON.parse(out.split('\n').find((l) => l.startsWith('SEED'))!.slice(4)) as Seed
})

/** Every page and GET handler, straight from the folder tree, with real ids filled in. */
function addresses(c: Case): { template: string; url: string }[] {
  const files = (readdirSync('src/app', { recursive: true }) as string[]).filter((f) => /(^|\/)(page|route)\.tsx?$/.test(f) && !/photos\/route|sync\/route/.test(f))
  return files.map((f) => {
    const template = `/${f.replace(/(^|\/)(page|route)\.tsx?$/, '').replace(/\([^)]+\)\/?/g, '')}`
    const id = template.startsWith('/admin/clients') ? c.clientId : template.startsWith('/admin/partners') ? c.partnerId : template.startsWith('/admin/requests') ? c.requestId
      : template.startsWith('/admin/settings/people') ? c.engineerId : template.startsWith('/admin/settings/checklist') ? s.checklistId : c.inspectionId
    const url = template.replace('[id]', id).replace('[inspectionId]', c.inspectionId).replace('[photoId]', c.photoId).replace('[version]', '1').replace('[format]', 'docx').replace('[token]', template.startsWith('/z') ? c.track : c.token)
    return { template, url }
  })
}
async function open(request: APIRequestContext, url: string, token: string | null, rsc = false) {
  const r = await request.get(rsc ? `${url}?_rsc` : url, { maxRedirects: 0, headers: { ...(token ? { Cookie: `hc_session=${token}` } : {}), ...(rsc ? { RSC: '1' } : {}) } })
  const body = (await r.body()).toString('utf8')
  const to = r.headers().location ?? /NEXT_REDIRECT;\w+;([^;]+);/.exec(body)?.[1] ?? ''
  // Redirects to a signed file are a success; redirects to our own pages are a refusal.
  const allowed = r.status() === 200 ? !to && !body.includes('NEXT_HTTP_ERROR_FALLBACK;404') : r.status() === 302 && /\/api\/files\?|X-Amz-Signature/.test(to)
  return { allowed, status: r.status(), body, to }
}
/** Amounts count only as whole numbers: random ids and signatures may contain the same digits. */
const has = (body: string, x: string) => (/^\d+$/.test(x) ? new RegExp(`(?<![\\w-])${x}(?![\\w-])`).test(body) : body.includes(x))
const PUBLIC = ['/', '/api/health', '/login', '/obshti-uslovia', '/poveritelnost', '/primeren-doklad', '/robots.txt', '/sitemap.xml', '/zayavi', '/z/[token]']
const REPORT = ['/r/[token]', '/r/[token]/pdf', '/r/[token]/photo/[photoId]']
const OWN = ['/api/inspections/[id]', '/engineer/inspections/[id]', '/engineer/inspections/[id]/findings']
const STAFF_FILE = ['/admin/reports/[inspectionId]/preview', '/api/inspections/[id]/photos/[photoId]']
const VERSION = '/admin/reports/[inspectionId]/v/[version]/[format]'
const VERSION_PAGE = '/admin/reports/[inspectionId]/v/[version]'
/** Only while there is something to correct; after the approval the versions take its place. */
const DRAFT = '/admin/reports/[inspectionId]/draft/[format]'

test('each person opens exactly what their role allows, and nobody but the admin receives internal data', async ({ request }) => {
  for (const [name, c] of [['open', s.open], ['sent', s.sent]] as const) {
    const report = name === 'sent' ? REPORT : []
    const version = name === 'sent' ? [VERSION] : [DRAFT]
    const who: Record<string, [token: string | null, allowed: string[]]> = {
      anonymous: [null, []], noSecondFactor: [s.people.noSecondFactor, ['/login/verify']], neverEnrolled: [s.people.neverEnrolled, []], temporary: [s.people.temporary, ['/password']],
      stranger: [s.people.stranger, ['/engineer', '/password']],
      owner: [c.owner, ['/engineer', '/password', ...OWN, ...STAFF_FILE, ...version]],
    }
    for (const [person, [token, extra]] of Object.entries(who)) {
      const expected = new Set([...PUBLIC, ...report, ...extra])
      if (token && !['noSecondFactor', 'neverEnrolled'].includes(person)) expected.delete('/login')
      for (const rsc of [false, true])
        for (const { template, url } of addresses(c)) {
          if (template === '/api/files' || (rsc && /^\/(api|robots|sitemap)/.test(template))) continue
          const r = await open(request, url, token, rsc)
          const at = `${name} ${person} ${rsc ? 'RSC ' : ''}${template} -> ${r.status} ${r.to}`
          expect(r.allowed, at).toBe(expected.has(template))
          expect(r.status, at).toBeLessThan(500)
          for (const x of s.secrets) expect(has(r.body, x), `${at} leaks ${x}`).toBe(false)
          if (!token || !r.allowed) for (const x of s.notes) expect(has(r.body, x), `${at} leaks ${x}`).toBe(false)
        }
    }
    // The admin sees the money, so the canaries above are really in the database.
    expect((await open(request, `/admin/requests/${c.requestId}`, s.people.admin)).body).toContain('КАНАРЧЕ-ОФИС')
    for (const { template, url } of addresses(c).filter((a) => a.template.startsWith('/admin/') && (name === 'sent' ? a.template !== DRAFT : ![VERSION, VERSION_PAGE].includes(a.template))))
      expect((await open(request, url, s.people.admin)).allowed, `admin ${template}`).toBe(true)
    expect((await open(request, `/review/${c.inspectionId}`, c.owner)).allowed).toBe(false)
  }
})
test('an unapproved report cannot be opened by any client link', async ({ request }) => {
  for (const t of [s.open.track, s.open.token || 'x', s.sent.track, 'A'.repeat(43)])
    for (const tail of ['', '/pdf', `/photo/${s.open.photoId}`]) expect((await open(request, `/r/${t}${tail}`, null)).allowed, tail).toBe(false)
  // A picture of another inspection through a valid link.
  expect((await open(request, `/r/${s.sent.token}/photo/${s.open.photoId}`, null)).allowed).toBe(false)
  expect((await open(request, `/r/${s.sent.share}`, null)).body).not.toContain('Споделете')
})
test('headers: policy with a fresh nonce, no framing, nothing personal cached', async ({ request }) => {
  const csp = async (url: string) => (await request.get(url)).headers()['content-security-policy']!
  const [a, b] = [await csp('/'), await csp('/')]
  // PHP writes no inline scripts at all, so it needs no nonce.
  if (PHP) expect(a).toContain("script-src 'self';")
  else {
    expect(a).toMatch(/script-src 'self' 'nonce-[^']+';/)
    expect(a).not.toBe(b)
  }
  const r = (await request.get(`/r/${s.sent.token}`)).headers()
  expect(r).toMatchObject({ 'cache-control': expect.stringContaining('no-store'), 'referrer-policy': 'no-referrer', 'x-robots-tag': expect.stringContaining('noindex'), 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' })
  expect((await request.get('/api/health')).headers()['content-security-policy']).toContain("default-src 'none'")
  expect((await request.get('/api/health', { headers: { Origin: 'https://evil.invalid' } })).headers()['access-control-allow-origin']).toBeUndefined()
})
test('screens run under the policy without a violation', async ({ page, context, baseURL }) => {
  const problems: string[] = []
  page.on('console', (m) => { if (/Content.Security.Policy|Refused to/i.test(m.text())) problems.push(`${page.url()} ${m.text()}`) })
  const as = async (token: string | null) => { await context.clearCookies(); if (token) await context.addCookies([{ name: 'hc_session', value: token, url: baseURL! }]) }
  const visit = async (url: string) => { await page.goto(url); await page.waitForLoadState('networkidle') }
  await as(null)
  for (const u of ['/', '/zayavi', '/primeren-doklad', '/login', `/z/${s.sent.track}`, `/r/${s.sent.token}`]) await visit(u)
  await page.getByRole('button', { name: /Сподел/ }).first().click()
  await as(s.people.admin)
  for (const u of ['/admin', '/admin/requests', `/admin/requests/${s.open.requestId}`, '/admin/schedule', '/admin/settings/prices', `/admin/reports/${s.sent.inspectionId}/preview`]) await visit(u)
  await as(s.open.reviewer)
  await visit(`/review/${s.open.inspectionId}`)
  const pictures = await page.locator('img').evaluateAll((all) => (all as HTMLImageElement[]).filter((i) => i.complete && !i.naturalWidth).map((i) => i.src))
  expect(pictures).toEqual([])
  await as(s.open.owner)
  for (const u of ['/engineer', `/engineer/inspections/${s.open.inspectionId}`, `/engineer/inspections/${s.open.inspectionId}/findings`]) await visit(u)
  expect(problems).toEqual([])
})
