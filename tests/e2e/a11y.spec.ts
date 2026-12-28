import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { signIn } from './helpers'
import { withDb } from './seed-inspection'

/** axe on the main screens of every role, on a phone, and the keyboard behaviour of the dialogs. */
type Ids = Record<'fresh' | 'calling' | 'booked' | 'client' | 'partner' | 'review' | 'returned' | 'working' | 'sent' | 'report' | 'track', string>
let ids: Ids
/** An admin of its own, so other specs keep their second-factor enrolment. */
const adminId = randomUUID()
const adminEmail = `${adminId}@demo.invalid`

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const out = execFileSync(...(process.env.HC_TEST_URL ? ['node', ['scripts/php-run.mjs', 'tests/e2e/seed-screens.ts']] : ['npx', ['tsx', '--conditions=react-server', 'tests/e2e/seed-screens.ts']]) as [string, string[]], { encoding: 'utf8' })
  ids = JSON.parse(out.split('\n').find((l) => l.startsWith('{'))!) as Ids
  await withDb(async (c) => {
    await c.query(`INSERT INTO users (id, email, name, password_hash, updated_at) SELECT $1, $2, 'Демо Екрани', password_hash, now() FROM users WHERE email = 'admin@demo.invalid'`, [adminId, adminEmail])
    await c.query(`INSERT INTO roles (user_id, role) VALUES ($1, 'admin')`, [adminId])
  })
})
test.afterAll(() => withDb((c) => c.query('DELETE FROM users WHERE id = $1', [adminId])))

async function check(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`), where).toEqual([])
}
async function screens(page: Page, urls: string[]) {
  for (const url of urls) {
    await page.goto(url)
    await expect(page.locator('h1').first()).toBeVisible()
    await check(page, url)
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${url} scrolls sideways`).toBeLessThanOrEqual(0)
  }
}
async function phone(browser: Browser, email?: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  if (email) {
    await withDb((c) => c.query('DELETE FROM rate_limits'))
    await signIn(page, email)
  }
  return page
}

test('public site, request tracking and report', async ({ browser }) => {
  const page = await phone(browser)
  await screens(page, ['/', '/primeren-doklad', '/zayavi', '/poveritelnost', '/obshti-uslovia', '/login', ids.track, ids.report, '/nyama-takava', '/r/greshen', '/z/greshen'])
  await page.goto('/nyama-takava')
  await expect(page.getByRole('heading', { name: 'Страницата не е намерена' })).toBeVisible()
  await expect(page).toHaveTitle(/^Страницата не е намерена/)
})

test('sharing a report', async ({ browser }) => {
  const page = await phone(browser)
  await page.goto(ids.report)
  await page.getByRole('button', { name: 'Сподели' }).click()
  await page.getByLabel('За кого е линкът').fill('Банка')
  await page.getByRole('button', { name: 'Направи линк' }).click()
  await expect(page.getByLabel('Линк за споделяне')).toHaveValue(/\/r\//)
  await check(page, 'share open')
})

test('admin', async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await phone(browser, adminEmail)
  await screens(page, [
    '/admin/requests', '/admin/requests?tab=visits', '/admin/requests?tab=all', '/admin/requests/new', '/admin/requests?q=nyamatakava', `/admin/requests/${ids.calling}`, `/admin/requests/${ids.booked}`, '/admin/requests/nyama', '/admin/schedule', '/admin/schedule?view=day',
    '/admin/reports', `/admin/reports/${ids.sent}`, `/admin/reports/${ids.sent}/v/1`, `/admin/reports/${ids.review}`, `/admin/reports/${ids.review}/preview`, '/admin/clients', `/admin/clients/${ids.client}`, '/admin/partners', `/admin/partners/${ids.partner}`, '/admin/stats', '/password',
    ...['', '/prices', '/work', '/people', '/messages', '/company', '/recommendations', '/checklist', '/audit'].map((p) => `/admin/settings${p}`),
  ])
  // The menu says where we are, also on a deeper page.
  await page.goto(`/admin/requests/${ids.calling}`)
  const here = page.getByRole('navigation', { name: 'Основно меню' }).locator('[aria-current="page"]')
  await expect(here).toHaveText('Заявки')
  await expect(here).toBeInViewport()
  await page.getByRole('button', { name: 'Да звънна по-късно' }).click()
  await check(page, 'call later open')
  await page.getByRole('button', { name: 'Отказва се' }).click()
  await check(page, 'declined open')
})

test('reviewer', async ({ browser }) => {
  const page = await phone(browser, 'reviewer@demo.invalid')
  await screens(page, [`/review/${ids.review}`, `/review/${ids.sent}`])
  await page.goto(`/review/${ids.review}`)
  await page.getByRole('button', { name: 'Започни проверката' }).or(page.getByRole('button', { name: /^Редактирай: / })).first().click()
  await expect(page.getByLabel('Какво видяхме')).toBeVisible()
  await check(page, 'finding form')
  // Closing the form gives the focus back to the button that opened it.
  await page.getByRole('button', { name: 'Отказ', exact: true }).first().click()
  await expect(page.getByRole('button', { name: /^Редактирай: / }).first()).toBeFocused()
  // Photo viewer: opens from the keyboard, Escape closes it and returns the focus.
  const photo = page.getByRole('button', { name: /^Отвори снимка: / }).first()
  await photo.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await check(page, 'photo viewer')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(photo).toBeFocused()
})

test('engineer', async ({ browser }) => {
  const page = await phone(browser, 'engineer@demo.invalid')
  await screens(page, ['/engineer', `/engineer/inspections/${ids.working}/findings`])
  await page.goto(`/engineer/inspections/${ids.working}`)
  const add = page.getByRole('button', { name: 'Добави помещение' })
  await expect(add).toBeVisible()
  await check(page, 'rooms')
  await add.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Ново помещение' })
  await expect(sheet).toBeVisible()
  await check(page, 'new room sheet')
  // Tab never reaches the page behind the sheet.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(add).toBeFocused()
})
