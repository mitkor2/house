import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { freshPhone } from '../helpers/submission'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('a client submits a request from a phone and follows it', async ({ page, context }) => {
  await page.goto('/?ref=NEPOZNAT')
  await expect(page.locator('a[href^="tel:+359"]').first()).toBeVisible()
  await expect(page.locator('main').getByText('Примерен доклад')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([])
  await page.locator('main').getByRole('link', { name: 'Заяви оглед', exact: true }).first().click()

  await page.locator('form[data-ready="true"]').waitFor()
  await expect(page.locator('main a[href^="tel:+359"]').first()).toBeInViewport()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([])
  const send = page.getByRole('button', { name: 'Звъннете ми' })
  await send.click()
  await expect(page.getByLabel('Име', { exact: true })).toBeFocused()
  await page.getByLabel('Име', { exact: true }).fill('Измислен Купувач')
  await page.getByLabel('Телефон').fill(freshPhone())
  await page.getByLabel(/Какво искате да огледаме/).fill('Двустаен, измислен квартал')
  const consent = page.getByRole('checkbox', { name: /Давам съгласие/ })
  await expect(consent).not.toBeChecked()
  await send.click()
  await expect(page.getByText('Нужно е съгласие')).toBeVisible()
  await consent.check()
  await send.click()

  await expect(page.getByRole('heading', { name: 'Благодарим Ви. Ще Ви звъннем.' })).toBeVisible()
  await expect(page.getByTestId('request-number')).toHaveText(/^HC-\d{4}-\d{4,}$/)
  const number = await page.getByTestId('request-number').innerText()
  expect(await context.cookies()).toEqual([])
  await page.getByTestId('track-link').click()
  await expect(page).toHaveURL(/\/z\/[\w-]{43}$/)
  await expect(page.getByText(number)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Получихме заявката' })).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([])
  // A package chosen on the first page is remembered.
  await page.goto('/zayavi?paket=detailed')
  await expect(page.getByText(/Избран пакет: Детайлна/)).toBeVisible()
})

test('settings are closed to visitors and unknown links show nothing', async ({ page }) => {
  await page.goto('/admin/settings/people')
  await expect(page).toHaveURL(/\/login$/)
  const r = await page.goto(`/z/${'x'.repeat(43)}`)
  expect(r!.status()).toBe(404)
  expect(r!.headers()['x-robots-tag']).toContain('noindex')
  await expect(page.getByText('Линкът не е намерен')).toBeVisible()
})

test('a missing page runs its own scripts', async ({ page }) => {
  const blocked: string[] = []
  page.on('console', (m) => { if (m.text().includes('Content Security Policy')) blocked.push(m.text()) })
  expect((await page.goto('/nyama-takava'))!.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Страницата не е намерена' })).toBeVisible()
  expect(blocked).toEqual([])
})

test('a form opened before an update asks for a reload before sending again', async ({ page }) => {
  const fill = async () => {
    await page.locator('form[data-ready="true"]').waitFor()
    await page.getByLabel('Име', { exact: true }).fill('Измислен Купувач')
    await page.getByLabel('Телефон').fill(freshPhone())
    await page.getByRole('checkbox', { name: /Давам съгласие/ }).check()
    await page.getByRole('button', { name: 'Звъннете ми' }).click()
  }
  await page.goto('/zayavi')
  // The server does not know the action of an older build.
  const php = !!process.env.HC_TEST_URL
  const posts = php ? '**/_action' : '**/zayavi*'
  await page.route(posts, (route) => {
    const r = route.request()
    if (php) return route.continue({ postData: JSON.stringify({ ...(r.postDataJSON() as object), id: 'gone.fn' }) })
    return route.continue(r.method() === 'POST' ? { headers: { ...r.headers(), 'next-action': `40${'0'.repeat(40)}` } } : {})
  })
  await fill()
  await expect(page.getByText(/Презаредете страницата и изпратете отново/)).toBeVisible()
  await page.unroute(posts)
  await page.reload()
  await fill()
  await expect(page.getByTestId('request-number')).toBeVisible()
})
