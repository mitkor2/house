import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import sharp from 'sharp'
import { freshPhone, nextTuesday } from '../helpers/submission'
import { signIn } from './helpers'
import { withDb } from './seed-inspection'

/**
 * The whole way of one request, through the real screens, on a production build with the worker running.
 * Nothing but the staff accounts is written to the database by hand. Invented people only.
 * Set E2E_PDF_DIR to keep the PDF files.
 */
const run = randomUUID().slice(0, 8)
const staff = {
  admin: { email: `a-${run}@demo.invalid`, name: `Админ ${run}`, from: 'admin@demo.invalid', roles: ['admin'] },
  engineer: { email: `e-${run}@demo.invalid`, name: `Инженер ${run}`, from: 'engineer@demo.invalid', roles: ['engineer'] },
  reviewer: { email: `r-${run}@demo.invalid`, name: `Втори админ ${run}`, from: 'engineer@demo.invalid', roles: ['admin'] },
}
test.use({ actionTimeout: 20_000 })
const FEE = '7777'
const clientEmail = `klient-${run}@demo.invalid`
const INTERNAL = `Вътрешно ${run}: клиентът бърза`
const visitDay = nextTuesday()
/** The hosting copy (PHP) keeps its mail in its own folder and sends every server action to one address. */
const PHP = !!process.env.HC_TEST_URL
const OUTBOX = path.resolve(process.env.HC_MAIL_DIR ?? '.data/outbox')
const ACTIONS = PHP ? '**/_action' : '**/review/*'

test.beforeAll(() => withDb(async (c) => {
  await c.query('DELETE FROM rate_limits')
  for (const s of Object.values(staff)) {
    const id = randomUUID()
    await c.query('INSERT INTO users (id, email, name, password_hash, fee_cents, updated_at) SELECT $1, $2, $3, password_hash, $4, now() FROM users WHERE email = $5', [id, s.email, s.name, s === staff.engineer ? Number(FEE) : null, s.from])
    for (const role of s.roles) await c.query('INSERT INTO roles (user_id, role) VALUES ($1, $2::"RoleName")', [id, role])
  }
}))
// Kept because the inspection points at them, but out of the way of the other specs.
test.afterAll(() => withDb((c) => c.query('UPDATE users SET active = false WHERE email = ANY($1)', [Object.values(staff).map((s) => s.email)])))

/** An admin enrols once; the later tests of this file need the same secret. */
const secrets: Partial<Record<keyof typeof staff, string>> = {}
const signedIn = async (browser: Browser, who: keyof typeof staff, viewport = { width: 1280, height: 900 }) => {
  const page = await (await browser.newContext({ viewport })).newPage()
  secrets[who] = await signIn(page, staff[who].email, secrets[who])
  return page
}

async function submitForm(page: Page, name: string, address: string, pack: 'Детайлна' | 'Не съм сигурен' = 'Детайлна') {
  await page.goto('/zayavi')
  await expect(page.locator('form[data-ready="true"]')).toBeVisible()
  const next = () => page.getByRole('button', { name: 'Напред' }).click()
  await page.getByRole('radio', { name: new RegExp(`^${pack}`) }).check()
  await next()
  await page.getByRole('radio', { name: 'Апартамент', exact: true }).check()
  await page.getByLabel('Град или село').fill('София')
  await page.getByLabel('Квартал').fill('Измислен')
  await page.getByLabel(/^Адрес/).fill(address)
  await page.getByLabel('Площ, кв.м').fill('72')
  await page.getByLabel('Етаж').fill('3')
  await page.getByLabel('Брой стаи').fill('3')
  await page.getByRole('radio', { name: 'Старо', exact: true }).check()
  await page.getByRole('radio', { name: 'Панел' }).check()
  await expect(page.getByTestId('price')).toContainText(pack === 'Детайлна' ? '180 €' : 'когато изберем заедно пакета')
  await next()
  await page.getByLabel('Дата').fill(visitDay)
  await page.getByRole('radio', { name: 'Сутрин' }).check()
  await page.getByRole('radio', { name: 'Брокер' }).check()
  await next()
  await page.getByLabel('Име', { exact: true }).fill(name)
  const phone = freshPhone()
  await page.getByLabel('Телефон').fill(phone)
  await page.getByRole('checkbox', { name: /Давам съгласие/ }).check()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: 'Изпратете заявката' }).click()
  const number = await page.getByTestId('request-number').innerText()
  return { number, phone: `+359${phone.slice(1)}`, track: (await page.getByTestId('track-link').getAttribute('href'))! }
}
async function openRequest(page: Page, number: string) {
  await page.goto('/admin/requests')
  await page.getByLabel('Търсене').fill(number)
  await page.getByRole('button', { name: 'Покажи' }).click()
  await expect(page.getByText('Намерени: 1')).toBeVisible()
  await page.locator('main a[href^="/admin/requests/"]').filter({ visible: true }).first().click()
  await expect(page.getByRole('button', { name: 'Говорихме' })).toBeVisible()
}
const talked = async (page: Page) => {
  await page.getByRole('button', { name: 'Говорихме' }).click()
  await expect(page.getByText('Записано: Говорихме.')).toBeVisible()
}
const pickVisit = async (page: Page, time: string) => {
  await page.getByText(staff.engineer.name, { exact: true }).click()
  await page.getByLabel('Друга дата').fill(visitDay)
  await page.getByRole('button', { name: time, exact: true }).click()
}

/** The on-site screen. */
const q = (p: Page, key: string) => p.locator(`#q-${key}`)
const room = async (p: Page, name: string) => {
  const list = p.getByRole('button', { name: 'Добави помещение' })
  const back = p.getByRole('button', { name: 'Към помещенията' })
  await expect(back.or(list).first()).toBeVisible()
  if (await back.isVisible()) await back.click()
  await p.getByRole('main').getByRole('button', { name: new RegExp(`^${name} \\d+ от`) }).click()
  await expect(p.getByRole('heading', { level: 1, name })).toBeVisible()
}
const pick = (p: Page, key: string, value: string) => q(p, key).getByRole('button', { name: value, exact: true }).click()
const number = async (p: Page, key: string, label: string | RegExp, value: string, nth = 0) => {
  const box = q(p, key).getByRole('textbox', { name: label }).nth(nth)
  await box.fill(value)
  await box.blur()
}
const size = async (p: Page, height: string) => {
  await number(p, 'room_size', /дължина$/i, '4,00')
  await number(p, 'room_size', /ширина$/i, '3,20')
  await number(p, 'room_size', /височина$/i, height)
}
const picture = (hue: number) => sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 90 + hue, g: 150, b: 200 - hue } } }).jpeg().toBuffer()
let shots = 0
const photo = async (p: Page, key: string) => {
  const n = ++shots
  await q(p, key).getByLabel(/^Снимка от галерията/).setInputFiles({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: await picture(n * 15) })
  await expect(q(p, key).getByRole('button', { name: /^Снимка 1/ })).toBeVisible()
}
const saved = (p: Page) => expect(p.getByTestId('save-state')).toHaveText('Записано', { timeout: 60_000 })

type Mail = { to: string; subject: string; text: string }
const mailsTo = (to: string): Mail[] => readdirSync(OUTBOX).filter((f) => f.includes('-mail-')).sort().map((f) => JSON.parse(readFileSync(path.join(OUTBOX, f), 'utf8')) as Mail).filter((m) => m.to === to)
const reportLinks = () => mailsTo(clientEmail).flatMap((m) => m.text.match(/\/r\/[\w-]{20,}/g) ?? [])
async function downloadPdf(page: Page, name: string) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Свали PDF' }).click()])
  const dir = process.env.E2E_PDF_DIR ?? path.join(tmpdir(), `hc-full-path-${run}`)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  await download.saveAs(file)
  const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })
  return { text, flat: text.replace(/\s+/g, ' '), pages: text.split('\f').filter((t) => t.trim()) }
}

test('from the public form to the downloaded PDF, and a correction', async ({ browser }) => {
  test.setTimeout(600_000)

  // --- The client, on a phone
  const client = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const mine = await submitForm(client, 'Измислен Купувач', `ул. Измислена ${run}`)
  const other = await submitForm(client, 'Друг Купувач', `ул. Друга ${run}`)
  expect(mine.number).not.toBe(other.number)

  // --- The admin calls, completes the details and books
  const admin = await signedIn(browser, 'admin')
  await openRequest(admin, mine.number)
  await expect(admin.locator(`a[href="tel:${mine.phone}"]`).first()).toBeVisible()
  await admin.getByLabel('Бележка от разговора').fill(INTERNAL)
  await talked(admin)
  await admin.getByLabel('Имейл на клиента').fill(clientEmail)
  await admin.getByLabel('Вход и звънец').fill('вх. Б')
  await admin.getByLabel('Вход и звънец').blur()
  await admin.getByRole('group', { name: 'Има ли газ' }).getByRole('button', { name: 'Не' }).click()
  await admin.getByRole('group', { name: 'Има ли газ' }).getByRole('button', { name: 'Не' }).and(admin.locator('[aria-pressed="true"]')).waitFor()
  await expect.poll(() => withDb(async (c) => (await c.query('SELECT c.email FROM requests r JOIN clients c ON c.id = r.client_id WHERE r.number = $1', [mine.number])).rows[0].email)).toBe(clientEmail)
  await admin.reload()

  // A colleague has the other request open with the same engineer and hour before the first one is booked.
  const late = await admin.context().newPage()
  await openRequest(late, other.number)
  await talked(late)
  await pickVisit(late, '10:00')
  await pickVisit(admin, '10:00')
  await admin.getByRole('button', { name: 'Потвърди часа' }).click()
  await expect(admin.getByRole('button', { name: 'Премести огледа' })).toBeVisible()
  await late.getByRole('button', { name: 'Потвърди часа' }).click()
  await expect(late.getByText(/Инженерът вече има оглед по това време/)).toBeVisible()
  await expect(late.getByRole('button', { name: /10:00/ })).toBeDisabled()
  expect(await withDb(async (c) => (await c.query('SELECT status FROM requests WHERE number = $1', [other.number])).rows[0].status)).toBe('calling')
  await late.close()

  // The client sees the confirmed hour and gets it by e-mail.
  await client.goto(mine.track)
  await expect(client.getByText(/10:00/).first()).toBeVisible()
  await expect.poll(() => mailsTo(clientEmail).length, { timeout: 30_000 }).toBeGreaterThan(0)

  // --- The engineer, on a phone
  const site = await signedIn(browser, 'engineer', { width: 390, height: 844 })
  await expect(site.getByText(`София, Измислен, ул. Измислена ${run}`)).toBeVisible()
  await expect(site.getByText(INTERNAL)).toHaveCount(0)
  await site.getByRole('button', { name: 'Отвори огледа' }).click()
  await site.waitForURL(/\/engineer\/inspections\//)
  const inspectionId = site.url().match(/inspections\/([\w-]{36})/)![1]!
  await expect(site.getByRole('button', { name: 'Старо', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await site.getByRole('button', { name: 'Обединени' }).click()
  await site.getByRole('button', { name: 'Заедно' }).click()
  const count = (kind: string) => site.getByRole('group', { name: kind, exact: true })
  const more = async (kind: string, to: string) => {
    const now = Number(await count(kind).getByRole('status').innerText())
    for (let i = now; i < Number(to); i++) await count(kind).getByRole('button', { name: `${kind}: повече` }).click()
    await expect(count(kind).getByRole('status')).toHaveText(to)
  }
  await more('Спалня', '2')
  await more('Тоалетна', '1')
  await more('Тераса', '1')
  await site.getByRole('button', { name: 'Под 20 м' }).click()
  await site.getByRole('button', { name: 'Започни с 7 помещения' }).click()
  const main = site.getByRole('main')
  await expect(main.getByRole('button', { name: /^Спалня/ })).toHaveCount(2)
  await expect(site.getByText('Спалня 3')).toHaveCount(0)

  // The property as a whole
  await room(site, 'Общо за имота')
  await number(site, 'breakers', /./, '11')
  await pick(site, 'rcd', 'Не')
  await photo(site, 'rcd')
  await pick(site, 'pe', 'Не е проверено')
  await site.getByRole('dialog').getByRole('button', { name: 'Няма уред' }).click()
  await expect(q(site, 'pe')).toContainText('Няма уред')
  await pick(site, 'panel', 'Да')
  await pick(site, 'heating', 'Климатици')
  for (const hidden of ['tec_place', 'tec_access', 'tec_valves', 'tec_meter', 'act15']) await expect(q(site, hidden)).toHaveCount(0)

  await room(site, 'Коридор')
  await number(site, 'narrowest', /./, '0,88')
  await room(site, 'Спалня 1')
  await size(site, '2,51')
  await pick(site, 'floor', 'Компрометирано')
  await photo(site, 'floor')
  await room(site, 'Спалня 2')
  await size(site, '2,60')
  await q(site, 'room_size').getByRole('button', { name: 'Стойност по проект' }).click()
  await number(site, 'room_size', /височина$/i, '2,62', 1)
  await pick(site, 'walls', 'Добро')
  await room(site, 'Кухня с всекидневна')
  await pick(site, 'dw_water', 'Не')

  // No window and no ventilation is red; with a window it is yellow.
  await room(site, 'Баня с тоалетна')
  await expect(q(site, 'waterproof')).toHaveCount(0)
  await q(site, 'window').getByRole('button', { name: /^Няма/ }).click()
  await pick(site, 'has_vent', 'Не')
  await photo(site, 'has_vent')
  await room(site, 'Тоалетна')
  await q(site, 'window').getByRole('button', { name: /^Добави/ }).click()
  await q(site, 'window').getByRole('textbox', { name: /Ширина/ }).fill('0,60')
  await q(site, 'window').getByRole('textbox', { name: /Височина/ }).first().fill('0,60')
  await pick(site, 'has_vent', 'Не')

  await room(site, 'Тераса')
  await number(site, 'railing_h', /./, '1,10')
  await number(site, 'railing_gap', /./, '12')
  await photo(site, 'railing_gap')
  await saved(site)

  // --- Findings: only what the answers say
  await site.getByRole('button', { name: 'Към помещенията' }).click()
  await site.getByRole('button', { name: 'Преглед преди предаване' }).click()
  await site.getByRole('link', { name: 'Към констатациите' }).click()
  await expect(site.getByRole('heading', { level: 1, name: 'Констатации' })).toBeVisible()
  const found = () => withDb(async (c) => (await c.query(
    `SELECT f.question_key, f.severity, coalesce(r.name, 'Общо') room FROM findings f LEFT JOIN inspection_rooms r ON r.id::text = f.scope
     WHERE f.inspection_id = $1 AND f.active ORDER BY 3, 1`, [inspectionId])).rows as { question_key: string; severity: string; room: string }[])
  const list = (await found()).map((f) => `${f.room}|${f.question_key}|${f.severity}`)
  expect(list.sort()).toEqual([
    'Баня с тоалетна|has_vent|red', 'Коридор|narrowest|info', 'Кухня с всекидневна|dw_water|info', 'Общо|rcd|red', 'Спалня 1|floor|yellow', 'Спалня 1|room_size|info', 'Тераса|railing_gap|red', 'Тоалетна|has_vent|yellow',
  ].sort())
  await expect(site.getByRole('heading', { name: 'Констатации (5)' })).toBeVisible()
  await expect(site.getByRole('heading', { name: 'Само за информация (3)' })).toBeVisible()
  const handIn = site.getByRole('button', { name: 'Предай за проверка' })
  await expect(handIn).toBeDisabled()
  await site.getByRole('checkbox', { name: /Потвърждавам, че тези въпроси не са проверени/ }).check()
  await expect(handIn).toBeEnabled({ timeout: 30_000 })
  await handIn.click()
  await expect(site.getByText('Огледът е предаден. Тук само виждате констатациите.')).toBeVisible()

  // --- The engineer cannot approve, by screen or by a replayed server call
  await expect(site.getByRole('link', { name: 'За проверка' })).toHaveCount(0)
  for (const url of ['/review', `/review/${inspectionId}`]) {
    await site.goto(url)
    await site.waitForURL('**/engineer')
  }

  // --- The admin who reviews
  const reviewer = await signedIn(browser, 'reviewer')
  await reviewer.goto('/review')
  await reviewer.locator(`a[href="/review/${inspectionId}"]`).first().click()
  let refused = false
  await reviewer.getByRole('button', { name: 'Започни проверката' }).click()
  await expect(reviewer.getByRole('button', { name: 'Одобри доклада' })).toBeDisabled()
  await reviewer.locator('#summary').fill('Открихме липса на дефектнотокова защита. Банята няма вентилация. Парапетът има твърде широки отвори.')
  await reviewer.getByRole('button', { name: 'Потвърди обобщението' }).click()
  await expect(reviewer.getByText('Обобщението е потвърдено.')).toBeVisible()
  await reviewer.getByRole('button', { name: 'Одобри доклада' }).click()
  // The same request is first sent with the engineer's own session.
  await reviewer.route(ACTIONS, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const { cookie: _c, ...headers } = await route.request().allHeaders()
    const r = await site.request.post(route.request().url(), { headers: Object.fromEntries(Object.entries(headers).filter(([k]) => !k.startsWith(':') && k !== 'content-length')), data: route.request().postDataBuffer()! })
    expect(await r.text()).toContain('"ok":false,"error":"Нямате права за това действие."')
    expect(await withDb(async (c) => (await c.query('SELECT r.status FROM requests r WHERE number = $1', [mine.number])).rows[0].status)).toBe('in_review')
    refused = true
    await route.continue()
  })
  await reviewer.getByRole('button', { name: 'Да, одобри' }).click()
  await expect(reviewer.getByRole('heading', { name: 'Поправка след одобрение' })).toBeVisible({ timeout: 30_000 })
  expect(refused).toBe(true)
  await reviewer.unroute(ACTIONS)

  // --- The worker makes the PDF and writes to the client
  await expect.poll(() => reportLinks().length, { timeout: 90_000 }).toBe(1)
  const link = reportLinks()[0]!
  await client.goto(link)
  await expect(client.getByRole('link', { name: 'Свали PDF' })).toBeVisible()
  await expect(client.getByText('Спалня 3')).toHaveCount(0)
  expect(await client.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const page1 = await client.content()

  const v1 = await downloadPdf(client, 'report.pdf')
  writeFileSync(path.join(process.env.E2E_PDF_DIR ?? tmpdir(), 'report.txt'), v1.text)
  expect(v1.flat).toContain(mine.number)
  for (const seen of ['Спалня 1', 'Спалня 2', '2,51 м', '0,88 м', 'съдомиялна', 'Климатици']) expect(v1.flat).toContain(seen)
  expect(v1.flat).toContain('Той не е конструктивно становище или сертификат.')
  v1.pages.forEach((t, n) => expect(t.replace(/\s+/g, ' ')).toContain(`Доклад ${PHP ? '№ ' : ''}${mine.number} housecheck.bg страница ${n + 1} от ${v1.pages.length}`))
  for (const text of [v1.flat, page1]) {
    for (const never of ['Спалня 3', 'ТЕЦ', FEE, '77,77', '150 €', 'възнагражд', INTERNAL, staff.admin.email, 'сертифициран', 'гарантираме', 'патентован']) expect(text).not.toContain(never)
  }
  const section = (title: string) => { const at = v1.flat.lastIndexOf(title); expect(at, title).toBeGreaterThan(-1); return v1.flat.slice(at) }
  expect(section('Какво не е проверено')).toMatch(/заземяване/i)
  const good = section('Какво е наред')
  expect(good.slice(0, good.indexOf('Какво не е проверено'))).not.toMatch(/заземяване/i)

  // --- A correction: a second version with a reason, the first one stays
  await reviewer.locator('#reopen').fill('Допълнена е препоръката.')
  await reviewer.getByRole('button', { name: 'Отвори за поправка' }).click()
  await expect(reviewer.locator('#summary')).toBeVisible()
  await client.reload()
  await expect(client.getByText('Открихме липса на дефектнотокова защита.', { exact: false }).first()).toBeVisible()
  await reviewer.locator('#summary').fill('Коригирано обобщение на доклада.')
  await reviewer.getByRole('button', { name: 'Потвърди обобщението' }).click()
  await expect(reviewer.getByText('Обобщението е потвърдено.')).toBeVisible()
  await reviewer.getByRole('button', { name: 'Одобри доклада' }).click()
  await reviewer.getByRole('button', { name: 'Да, одобри' }).click()
  await expect(reviewer.getByText('Версия 2', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => reportLinks().length, { timeout: 90_000 }).toBe(2)
  await client.goto(reportLinks()[1]!)
  await expect(client.getByText('Коригирано обобщение на доклада.').first()).toBeVisible()
  const v2 = await downloadPdf(client, 'report-v2.pdf')
  expect(v2.flat).toContain('Коригирано обобщение на доклада.')
  expect(v2.flat).toContain('Допълнена е препоръката.')

  await admin.goto(`/admin/reports/${inspectionId}`)
  await expect(admin.getByText('Версия 1', { exact: true })).toBeVisible()
  await expect(admin.getByText('Версия 2', { exact: true })).toBeVisible()
  const old = await admin.request.get(`/admin/reports/${inspectionId}/v/1/pdf`)
  expect(old.ok()).toBe(true)
  expect((await old.body()).subarray(0, 5).toString()).toBe('%PDF-')
  expect(await withDb(async (c) => (await c.query(`SELECT v.version, CASE WHEN v.snapshot::text LIKE $2 THEN 'first' ELSE 'second' END AS text FROM report_versions v JOIN reports r ON r.id = v.report_id WHERE r.inspection_id = $1 ORDER BY 1`, [inspectionId, '%Открихме липса на дефектнотокова%'])).rows)).toEqual([{ version: 1, text: 'first' }, { version: 2, text: 'second' }])
})

test('no package and no e-mail at first; changed after the engineer opened it; returned once; sent when the address is known', async ({ browser }) => {
  test.setTimeout(300_000)
  const late = `kasen-${run}@demo.invalid`
  const client = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const mine = await submitForm(client, 'Несигурен Купувач', `ул. Несигурна ${run}`, 'Не съм сигурен')
  await withDb((c) => c.query('UPDATE users SET totp_enabled_at = NULL, totp_secret_enc = NULL, totp_last_step = NULL WHERE email = $1', [staff.admin.email]))
  const admin = await signedIn(browser, 'admin')
  await openRequest(admin, mine.number)
  const requestPage = admin.url()
  await talked(admin)
  await pickVisit(admin, '14:00')
  await admin.getByRole('button', { name: 'Потвърди часа' }).click()
  await expect(admin.getByRole('button', { name: 'Премести огледа' })).toBeVisible()

  // Opened the evening before, then the client settles on the basic package.
  const site = await signedIn(browser, 'engineer', { width: 390, height: 844 })
  await site.getByRole('button', { name: 'Отвори огледа' }).click()
  await site.waitForURL(/\/engineer\/inspections\//)
  const inspectionPage = site.url()
  const inspectionId = inspectionPage.match(/inspections\/([\w-]{36})/)![1]!
  const level = () => withDb(async (c) => (await c.query('SELECT package_level FROM inspections WHERE id = $1', [inspectionId])).rows[0].package_level)
  expect(await level()).toBe('detailed')
  await admin.getByRole('group', { name: 'Предпочитан пакет' }).getByRole('button', { name: /^Основна/ }).click()
  await expect.poll(level).toBe('basic')

  await site.reload()
  await site.getByRole('button', { name: /^Започни с/ }).click()
  await room(site, 'Коридор')
  await pick(site, 'floor_level', 'Да')
  await saved(site)
  const handIn = async () => {
    await site.goto(`/engineer/inspections/${inspectionId}/findings`)
    await site.getByRole('checkbox', { name: /Потвърждавам, че тези въпроси не са проверени/ }).check()
    await site.getByRole('button', { name: 'Предай за проверка' }).click({ timeout: 30_000 })
    await expect(site.getByText('Огледът е предаден. Тук само виждате констатациите.')).toBeVisible()
  }
  await handIn()

  const reviewer = await signedIn(browser, 'reviewer')
  const decide = async () => {
    await reviewer.goto(`/review/${inspectionId}`)
    await reviewer.getByRole('button', { name: 'Започни проверката' }).click()
    await expect(reviewer.locator('#return-note')).toBeVisible()
  }
  await decide()
  await reviewer.locator('#return-note').fill('Проверете и стените в коридора.')
  await reviewer.getByRole('button', { name: 'Върни с бележка' }).click()
  await expect(reviewer.getByText('Върнат на инженера:')).toBeVisible()
  await site.goto('/engineer')
  await expect(site.getByRole('heading', { name: 'Върнати за поправка' })).toBeVisible()
  await expect(site.getByText('Проверете и стените в коридора.')).toBeVisible()
  await site.goto(inspectionPage)
  await expect(site.getByText('Върнат за поправка')).toBeVisible()
  await room(site, 'Коридор')
  await pick(site, 'walls', 'Компрометирано')
  await saved(site)
  await handIn()
  await decide()
  await expect(reviewer.getByRole('heading', { name: 'Констатации (1)' })).toBeVisible()
  await reviewer.locator('#summary').fill('Стените в коридора са компрометирани.')
  await reviewer.getByRole('button', { name: 'Потвърди обобщението' }).click()
  await expect(reviewer.getByText('Обобщението е потвърдено.')).toBeVisible()
  await reviewer.getByRole('button', { name: 'Одобри доклада' }).click()
  await reviewer.getByRole('button', { name: 'Да, одобри' }).click()
  await expect(reviewer.getByRole('heading', { name: 'Поправка след одобрение' })).toBeVisible({ timeout: 30_000 })

  // Nothing leaves without an address; the client is told so and the admin has a place for it.
  await expect.poll(() => withDb(async (c) => (await c.query('SELECT v.pdf_key IS NOT NULL ready FROM report_versions v JOIN reports r ON r.id = v.report_id WHERE r.inspection_id = $1', [inspectionId])).rows[0]?.ready), { timeout: 90_000 }).toBeTruthy()
  await client.goto(mine.track)
  await expect(client.getByText(/Нужен ни е Ваш имейл/)).toBeVisible()
  await admin.goto(requestPage)
  await admin.getByRole('link', { name: 'Към доклада' }).click()
  await expect(admin.getByText('Клиентът няма имейл. Попитайте го и го въведете тук.')).toBeVisible()
  await admin.getByLabel('Имейл на клиента').fill(late)
  await admin.getByRole('button', { name: 'Изпрати доклада' }).click()
  const links = () => mailsTo(late).flatMap((m) => m.text.match(/\/r\/[\w-]{20,}/g) ?? [])
  await expect.poll(() => links().length, { timeout: 60_000 }).toBe(1)
  await client.goto(links()[0]!)
  const pdf = await downloadPdf(client, 'report-basic.pdf')
  expect(pdf.flat).toMatch(/Пакет Основна/)
  expect(pdf.flat).toContain('Стени: състояние „Компрометирано“')
  expect(pdf.flat).not.toContain('Проверете и стените в коридора.')
})
