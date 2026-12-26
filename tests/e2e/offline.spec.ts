import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test'
import sharp from 'sharp'
import { startCable } from './cable'
import { signIn } from './helpers'
import { seedVisit, withDb } from './seed-inspection'

/** Everything that depends on the screens. Replace these when the real inspection screens are used. */
const ui = {
  path: (id: string) => `/engineer/offline-lab/${id}`,
  save: (p: Page) => p.getByTestId('save'),
  confirmWithOneBedroom: (p: Page) => p.getByRole('button', { name: 'Потвърдете с една спалня' }).click(),
  addBedroom: (p: Page) => p.getByRole('button', { name: 'Добави спалня' }).click(),
  room: (p: Page, name: string) => p.getByRole('region', { name }),
  answer: (p: Page, room: string, question: string, value: string) => p.getByTestId(`${room}-${question}`).getByRole('button', { name: value }).click(),
  shown: (p: Page, room: string, question: string) => p.getByTestId(`${room}-${question}`).locator('output'),
  addPhotos: (p: Page, room: string, files: { name: string; mimeType: string; buffer: Buffer }[]) => p.getByRole('region', { name: room }).getByLabel('Снимки').setInputFiles(files),
  photos: (p: Page) => p.getByAltText('Снимка'),
}
const keptOffline = (p: Page, path: string) => expect(p.locator('html')).toHaveAttribute('data-offline', path, { timeout: 30_000 })
const picture = (n: number) => sharp({ create: { width: 3000, height: 1500, channels: 3, background: { r: n * 12, g: 200 - n * 9, b: 90 } } }).withMetadata({ orientation: 6 }).jpeg().toBuffer()

let dir: string
let cable: Awaited<ReturnType<typeof startCable>>
let open: BrowserContext | undefined
test.beforeEach(async () => {
  // Repeated runs would otherwise meet the sign-in limit.
  await withDb((c) => c.query('DELETE FROM rate_limits'))
  dir = mkdtempSync(path.join(tmpdir(), 'hc-offline-')); cable = await startCable()
})
test.afterEach(async () => { await open?.close().catch(() => {}); cable.close(); rmSync(dir, { recursive: true, force: true }) })
/** The same phone every time: profile on disk, all traffic through the cable. */
async function browser(baseURL: string) {
  open = await chromium.launchPersistentContext(dir, { baseURL, locale: 'bg-BG', proxy: { server: cable.url } })
  const page = open.pages()[0] ?? (await open.newPage())
  return { context: open, page }
}

test('visit without a connection: answers, 20 photos and a browser restart arrive exactly once', async ({ baseURL }) => {
  // Opened the evening before; on site there is no signal at all.
  const { inspectionId, requestId } = await seedVisit(false)
  let { context, page } = await browser(baseURL!)
  await signIn(page, 'engineer@demo.invalid')
  await page.goto(ui.path(inspectionId))
  await expect(ui.save(page)).toHaveText('Записано')
  await keptOffline(page, ui.path(inspectionId))

  cable.unplug()
  await context.setOffline(true)
  await ui.confirmWithOneBedroom(page)
  await ui.addBedroom(page)
  await ui.answer(page, 'Спалня 1', 'walls', 'Добро')
  await ui.answer(page, 'Спалня 2', 'walls', 'Компрометирано')
  await ui.answer(page, 'Спалня 2', 'floor', 'Добро')
  await ui.addPhotos(page, 'Спалня 2', await Promise.all(Array.from({ length: 20 }, async (_, n) => ({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: await picture(n) }))))
  await expect(ui.photos(page)).toHaveCount(20, { timeout: 60_000 })
  await expect(ui.save(page)).toHaveText('Чака връзка (25)')
  await page.reload()
  await expect(ui.photos(page)).toHaveCount(20)

  await context.close()
  ;({ context, page } = await browser(baseURL!))
  // Still unplugged: the page itself has to come from the phone.
  await page.goto('/engineer')
  await expect(page.getByRole('banner')).toBeVisible()
  await page.goto(ui.path(inspectionId))
  await expect(ui.photos(page)).toHaveCount(20)
  await expect(ui.shown(page, 'Спалня 2', 'walls')).toHaveText('Компрометирано')
  await expect.poll(() => ui.photos(page).first().evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1000, 2000])
  await ui.answer(page, 'Спалня 1', 'floor', 'Добро')
  await expect(ui.save(page)).toHaveText('Чака връзка (26)')

  // Back online with a bad signal: the first answers from the server get lost on the way.
  cable.loseNextAnswers(3)
  cable.plug()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(ui.save(page)).toHaveText('Записано', { timeout: 90_000 })
  expect(cable.lost.length).toBe(3)

  await withDb(async (c) => {
    expect((await c.query('SELECT status FROM requests WHERE id = $1', [requestId])).rows).toEqual([{ status: 'in_progress' }])
    const count = async (sql: string) => Number((await c.query(sql, [inspectionId])).rows[0].n)
    expect(await count('SELECT count(*) n FROM photos WHERE inspection_id = $1 AND deleted_at IS NULL')).toBe(20)
    expect(await count('SELECT count(DISTINCT sha256) n FROM photos WHERE inspection_id = $1')).toBe(20)
    expect(await count('SELECT count(*) n FROM inspection_rooms WHERE inspection_id = $1 AND deleted_at IS NULL')).toBe(2)
    const answers = await c.query(`SELECT r.name, a.question_key, a.value->>'v' v, a.rev FROM answers a JOIN inspection_rooms r ON r.id::text = a.scope WHERE a.inspection_id = $1 ORDER BY 1, 2`, [inspectionId])
    expect(answers.rows).toEqual([
      { name: 'Спалня 1', question_key: 'floor', v: 'Добро', rev: 1 }, { name: 'Спалня 1', question_key: 'walls', v: 'Добро', rev: 1 },
      { name: 'Спалня 2', question_key: 'floor', v: 'Добро', rev: 1 }, { name: 'Спалня 2', question_key: 'walls', v: 'Компрометирано', rev: 1 },
    ])
  })
  await page.reload()
  await expect(ui.photos(page)).toHaveCount(20)
})

test('moving between screens offline works; signing out removes saved pages but not unsent data', async ({ baseURL }) => {
  const { inspectionId } = await seedVisit(true)
  const { page } = await browser(baseURL!)
  await signIn(page, 'engineer@demo.invalid')
  await keptOffline(page, '/engineer')
  await page.goto(ui.path(inspectionId))
  await ui.addBedroom(page)
  await expect(ui.room(page, 'Спалня 1')).toBeVisible()
  await expect(ui.save(page)).toHaveText('Записано')
  await keptOffline(page, ui.path(inspectionId))
  cable.unplug()
  await page.getByRole('link', { name: 'Моите огледи' }).click()
  await expect(page.getByRole('banner')).toBeVisible()
  await page.goBack()
  await ui.answer(page, 'Спалня 1', 'walls', 'Добро')
  await expect(ui.save(page)).toHaveText('Чака връзка (1)')
  const cached = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname)))).flat())
  expect((await cached()).filter((p) => p.startsWith('/api/') || p.startsWith('/admin'))).toEqual([])
  expect(await cached()).toContain(ui.path(inspectionId))

  // Someone else signs in on the same phone while the change is still unsent.
  await page.route('**/sync', (r) => r.abort())
  cable.plug()
  await page.goto('/engineer')
  await page.getByRole('button', { name: 'Изход' }).click()
  await page.waitForURL('**/login')
  await expect.poll(async () => (await cached()).includes(ui.path(inspectionId))).toBe(false)
  await page.unroute('**/sync')
  await signIn(page, 'engineer2@demo.invalid')
  await page.goto(ui.path(inspectionId))
  await expect(page.getByRole('alert').first()).toContainText('не е достъпен')
  await expect(page.getByText('Спалня 1')).toHaveCount(0)

  // The first person comes back: the change is sent.
  await page.goto('/engineer')
  await page.getByRole('button', { name: 'Изход' }).click()
  await page.waitForURL('**/login')
  await signIn(page, 'engineer@demo.invalid')
  await page.goto(ui.path(inspectionId))
  await expect(ui.save(page)).toHaveText('Записано')
  await expect(ui.shown(page, 'Спалня 1', 'walls')).toHaveText('Добро')
  await withDb(async (c) => expect((await c.query('SELECT 1 FROM answers WHERE inspection_id = $1', [inspectionId])).rowCount).toBe(1))
})
