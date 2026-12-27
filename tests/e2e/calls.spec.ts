import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { freshPhone } from '../helpers/submission'
import { signIn } from './helpers'
import { withDb } from './seed-inspection'

/** Uses its own admin and requests (invented people), so other specs keep their second-factor enrolment. */
const db = { query: (text: string, values?: unknown[]) => withDb((c) => c.query(text, values)) }
const adminId = randomUUID()
const email = `${adminId}@demo.invalid`
const created: { request: string; property: string; client: string }[] = []

async function addRequest(name: string) {
  const [request, property, client] = [randomUUID(), randomUUID(), randomUUID()]
  const phone = `+35988${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
  await db.query('INSERT INTO clients (id, name, phone) VALUES ($1, $2, $3)', [client, name, phone])
  await db.query(`INSERT INTO properties (id, type, city, district, area_dm2) VALUES ($1, 'apartment', 'София', 'Младост', 15000)`, [property])
  await db.query(
    `INSERT INTO requests (id, number, client_id, property_id, package_id, net_cents, vat_rate_bp, gross_cents, preferred_slots, call_time, consent_at, consent_version, track_token_hash, updated_at)
     SELECT $1, $2, $3, $4, id, 15000, 2000, 18000, '[{"date":"2031-01-10","part":"morning"}]', 'след 17:00', now(), 'e2e', $5, now() FROM packages WHERE level = 'detailed'`,
    [request, `E2E-${request.slice(0, 8)}`, client, property, randomUUID()],
  )
  created.push({ request, property, client })
  return { id: request, phone }
}

test.beforeAll(async () => {
  await db.query(`INSERT INTO users (id, email, name, password_hash, updated_at) SELECT $1, $2, 'Демо Обаждания', password_hash, now() FROM users WHERE email = 'admin@demo.invalid'`, [adminId, email])
  await db.query(`INSERT INTO roles (user_id, role) VALUES ($1, 'admin')`, [adminId])
})
test.afterAll(async () => {
  for (const c of created) {
    await db.query('DELETE FROM requests WHERE id = $1', [c.request])
    await db.query('DELETE FROM properties WHERE id = $1', [c.property])
    await db.query('DELETE FROM clients WHERE id = $1', [c.client])
  }
  await db.query('DELETE FROM users WHERE id = $1', [adminId])
})

test('the call screen works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { id, phone } = await addRequest('Измислен Клиент')
  await signIn(page, email)

  // Found by a part of the number, typed the local way
  await page.goto('/admin/requests')
  await page.getByLabel('Търсене').fill(`0${phone.slice(4, 7)} ${phone.slice(7, 10)} ${phone.slice(10)}`)
  await page.getByRole('button', { name: 'Търси' }).click()
  await expect(page.getByText('Намерени: 1')).toBeVisible()
  await page.locator('main ul').getByRole('link', { name: 'Измислен Клиент' }).click()
  await expect(page).toHaveURL(new RegExp(id))

  const dial = page.locator(`a[href="tel:${phone}"]`)
  await expect(dial).toBeInViewport()
  expect((await dial.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await expect(page.getByText('пт 10.01.2031, сутрин')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])

  // Three unanswered calls ask for a decision
  const noAnswer = page.getByRole('button', { name: 'Не вдига' })
  for (let i = 1; i <= 3; i++) {
    await noAnswer.click()
    await expect(page.getByText(`Не вдига: ${i}`, { exact: true })).toBeVisible()
    await expect(noAnswer).toBeEnabled()
  }
  await expect(page.getByText(/Клиентът не вдигна 3 пъти/)).toBeVisible()
  await page.getByRole('button', { name: 'Да звънна по-късно' }).click()
  await page.getByRole('button', { name: 'Запиши часа' }).click()
  await expect(page.getByText('Записано: Да звънна по-късно.')).toBeVisible()
  await expect(page.getByText(/Клиентът не вдигна/)).toBeHidden()

  // Details save themselves; the frozen price waits for an explicit tap
  await page.getByLabel('Адрес').fill('ул. Примерна 1')
  await page.getByLabel('Площ, кв.м').fill('151')
  await page.getByLabel('Площ, кв.м').blur()
  await page.getByText('Още данни за имота (по желание)').click()
  await page.getByRole('group', { name: 'Има ли газ' }).getByRole('button', { name: 'Не' }).click()
  await page.getByRole('button', { name: 'Приложи 204 €' }).click()
  await expect(page.getByRole('button', { name: 'Приложи 204 €' })).toBeHidden()
  await page.reload()
  await expect(page.getByLabel('Адрес')).toHaveValue('ул. Примерна 1')
  await expect(page.getByLabel('Площ, кв.м')).toHaveValue('151')
  await page.getByText('Още данни за имота (по желание)').click()
  await expect(page.getByRole('group', { name: 'Има ли газ' }).getByRole('button', { name: 'Не' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('204 €', { exact: true })).toBeVisible()
  await page.getByText('История', { exact: true }).click()
  await expect(page.getByText('Нова цена: 204 € (преди 180 €)')).toBeVisible()

  // Refusal needs a reason
  await page.getByRole('button', { name: 'Отказва се' }).click()
  await expect(page.getByRole('button', { name: 'Запиши отказа' })).toBeDisabled()
  await page.getByRole('button', { name: 'Цената', exact: true }).click()
  await page.getByRole('button', { name: 'Запиши отказа' }).click()
  await expect(page.getByText('Заявката е отказана.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Не вдига' })).toHaveCount(0)
})

test('a price agreed by phone for a package without one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { id } = await addRequest('Измислен Клиент')
  await db.query(`UPDATE requests SET net_cents = NULL, vat_rate_bp = NULL, gross_cents = NULL, package_id = (SELECT id FROM packages WHERE level = 'full') WHERE id = $1`, [id])
  await db.query('UPDATE users SET totp_enabled_at = NULL, totp_secret_enc = NULL, totp_last_step = NULL WHERE id = $1', [adminId])
  await signIn(page, email)
  await page.goto(`/admin/requests/${id}`)
  const price = page.getByLabel('Договорена цена с ДДС, €')
  const save = page.getByRole('button', { name: 'Запиши цената' })
  await price.fill('много')
  await save.click()
  await expect(page.getByText('Напишете цена в евро, например 250 или 250,50.')).toBeVisible()
  await price.fill('250,50')
  await save.click()
  await expect(page.getByText('250,50 €', { exact: true })).toBeVisible()
  await expect(page.getByText('Договорена по телефона.')).toBeVisible()
  await page.getByText('История', { exact: true }).click()
  await expect(page.getByText('Договорена цена: 250,50 € (преди по запитване)')).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/price-ok.png`, fullPage: true })
  // Another package without a price asks for it again
  await page.getByRole('group', { name: 'Пакет' }).getByRole('button', { name: 'Основна' }).click()
  await expect(page.getByText(/за него няма обявена цена/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/price-again.png`, fullPage: true })
})

test('a new request appears within a minute without reloading', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)
  await db.query('UPDATE users SET totp_enabled_at = NULL, totp_secret_enc = NULL, totp_last_step = NULL WHERE id = $1', [adminId])
  await signIn(page, email)
  await page.getByLabel('Звук при нова заявка').check()
  const name = `Нова ${randomUUID().slice(0, 6)}`
  await addRequest(name)
  await expect(page.getByRole('link', { name })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Нови заявки, откакто гледате: 1')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Звук при нова заявка')).toBeChecked()
})

test('a request is written down during a call, priced and booked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await db.query('UPDATE users SET totp_enabled_at = NULL, totp_secret_enc = NULL, totp_last_step = NULL WHERE id = $1', [adminId])
  await signIn(page, email)
  await page.getByRole('link', { name: 'Нова заявка от обаждане' }).click()
  await page.getByRole('button', { name: 'Запиши и продължи' }).click()
  await expect(page.getByLabel('Име')).toBeFocused()
  const name = `Обаждане ${randomUUID().slice(0, 6)}`
  await page.getByLabel('Име').fill(name)
  await page.getByLabel('Телефон').fill(freshPhone())
  await page.getByLabel(/Какво иска клиентът/).fill('Двустаен, иска оглед скоро')
  await page.getByRole('button', { name: 'Запиши и продължи' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByText(/По телефона/)).toBeVisible()
  await expect(page.getByText('Първо попълнете населеното място и вида на имота.', { exact: false })).toBeVisible()
  await page.getByLabel('Населено място').fill('София')
  await page.getByRole('group', { name: 'Вид имот' }).getByRole('button', { name: 'Апартамент' }).click()
  await page.getByLabel('Площ, кв.м').fill('72')
  await page.getByRole('group', { name: 'Пакет' }).getByRole('button', { name: 'Детайлна' }).click()
  // The first price and the calendar appear by themselves.
  await expect(page.getByText('180 €', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Друга дата')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.goto('/admin/requests')
  await expect(page.getByRole('link', { name })).toBeVisible()
  const row = (await db.query('SELECT r.id, r.property_id, r.client_id FROM requests r JOIN clients c ON c.id = r.client_id WHERE c.name = $1', [name])).rows[0]
  created.push({ request: row.id, property: row.property_id, client: row.client_id })
})
