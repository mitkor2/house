import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { filled, freshPhone, nextTuesday } from '../helpers/submission'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('a client submits a request from a phone and follows it', async ({ page, context }) => {
  await page.goto('/?ref=NEPOZNAT')
  await expect(page.locator('a[href^="tel:+359"]').first()).toBeVisible()
  await expect(page.locator('main').getByText('Примерен доклад')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([])
  await page.locator('main').getByRole('link', { name: 'Заяви оглед', exact: true }).first().click()

  await page.locator('form[data-ready="true"]').waitFor()
  const next = page.getByRole('button', { name: 'Напред' })
  await next.click()
  await expect(page.getByText('Изберете пакет или „Не съм сигурен“.')).toBeVisible()
  await page.getByRole('radio', { name: /Детайлна/ }).check()
  await next.click()

  await expect(page.getByRole('heading', { name: 'Стъпка 2 от 4: Имот' })).toBeVisible()
  await page.getByRole('radio', { name: 'Апартамент' }).check()
  await page.getByLabel('Град или село').fill('София')
  await page.getByLabel('Квартал').fill('Измислен квартал')
  await page.getByLabel(/^Адрес/).fill('ул. Примерна 7')
  await page.getByLabel('Площ, кв.м').fill('151')
  await expect(page.getByTestId('price')).toContainText('204 €')
  await page.getByLabel('Площ, кв.м').fill('150')
  await expect(page.getByTestId('price')).toContainText('180 €')
  await page.getByLabel('Етаж').fill('4')
  await page.getByLabel('Брой стаи').fill('3')
  await page.getByRole('radio', { name: 'Старо' }).check()
  await page.getByRole('radio', { name: 'Панел' }).check()
  await next.click()

  await expect(page.getByText('Ще Ви се обадим, за да уточним точния час. Часът не е запазен, докато не го потвърдим.')).toBeVisible()
  // What was typed survives a refresh and the browser's back button.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Стъпка 3 от 4: Кога' })).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('Площ, кв.м')).toHaveValue('150')
  await next.click()
  await page.getByLabel('Дата').fill(nextTuesday())
  await page.getByRole('radio', { name: 'Следобед' }).check()
  await page.getByRole('radio', { name: 'Брокер' }).check()
  await next.click()

  await page.getByLabel('Име', { exact: true }).fill('Измислен Купувач')
  await page.getByLabel('Телефон').fill(freshPhone())
  const consent = page.getByRole('checkbox', { name: /Давам съгласие/ })
  await expect(consent).not.toBeChecked()
  await page.getByRole('button', { name: 'Изпратете заявката' }).click()
  await expect(page.getByText('Нужно е съгласие')).toBeVisible()
  await consent.check()
  await page.getByRole('button', { name: 'Изпратете заявката' }).click()

  await expect(page.getByTestId('request-number')).toHaveText(/^HC-\d{4}-\d{4,}$/)
  await page.reload()
  const number = await page.getByTestId('request-number').innerText()
  expect(await context.cookies()).toEqual([])
  await page.getByTestId('track-link').click()
  await expect(page).toHaveURL(/\/z\/[\w-]{43}$/)
  await expect(page.getByText(number)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Получихме заявката' })).toBeVisible()
  await expect(page.getByText('180 € с ДДС')).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([])
  // Back on the form, the personal data is gone.
  await page.goto('/zayavi?stapka=4')
  await expect(page.getByRole('heading', { name: 'Стъпка 1 от 4: Пакет' })).toBeVisible()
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

test('a form opened before an update asks for a reload and keeps what was typed', async ({ page }) => {
  await page.goto('/zayavi')
  await page.evaluate((draft) => sessionStorage.setItem('hc_request', JSON.stringify({ draft, done: null })), filled())
  await page.goto('/zayavi?stapka=4')
  // The server does not know the action of an older build.
  const php = !!process.env.HC_TEST_URL
  const posts = php ? '**/_action' : '**/zayavi*'
  await page.route(posts, (route) => {
    const r = route.request()
    if (php) return route.continue({ postData: JSON.stringify({ ...(r.postDataJSON() as object), id: 'gone.fn' }) })
    return route.continue(r.method() === 'POST' ? { headers: { ...r.headers(), 'next-action': `40${'0'.repeat(40)}` } } : {})
  })
  await page.getByRole('button', { name: 'Изпратете заявката' }).click()
  await expect(page.getByText(/Презаредете страницата и изпратете отново/)).toBeVisible()
  await page.unroute(posts)
  await page.reload()
  await expect(page.getByLabel('Име', { exact: true })).toHaveValue('Тест Купувач')
  await page.getByRole('button', { name: 'Изпратете заявката' }).click()
  await expect(page.getByTestId('request-number')).toBeVisible()
})
