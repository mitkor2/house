import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

const NAME = 'Свали приложението'

test('the platform installs from the sign-in page and from every screen after it', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/login')
  const cdp = await context.newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // A test window is private, where nothing can be installed; everything else must be in order.
  expect(installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([])

  // The browser's own window, when it offers one.
  await page.evaluate(() => {
    const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.body.dataset.asked = 'yes' }, userChoice: Promise.resolve({ outcome: 'dismissed' }) })
    window.dispatchEvent(e)
  })
  await page.getByRole('button', { name: NAME }).click()
  await expect(page.locator('body')).toHaveAttribute('data-asked', 'yes')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Without one the person is told what to press.
  await page.getByRole('button', { name: NAME }).click()
  await expect(page.getByRole('dialog', { name: NAME })).toContainText('Chrome или Edge')
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.getByRole('button', { name: 'Разбрах' }).click()

  await signIn(page, 'engineer@demo.invalid')
  await expect(page.getByRole('button', { name: NAME })).toBeVisible()
  await page.getByRole('button', { name: 'Скрий предложението за приложението' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Моите огледи' })).toBeVisible()
  await expect(page.getByRole('button', { name: NAME })).toBeHidden()
  // It can still be found in the profile, and in the menu of a computer.
  await page.goto('/password')
  await expect(page.getByRole('button', { name: NAME })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/engineer')
  await expect(page.getByRole('button', { name: NAME })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByRole('button', { name: NAME })).toHaveCount(0)
  await context.close()
})
test('an iPhone gets its own steps; clients are not offered the platform', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' })
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByRole('button', { name: NAME }).click()
  await expect(page.getByRole('dialog')).toContainText('Safari')
  await page.goto('/zayavi')
  await expect(page.getByLabel('Телефон')).toBeVisible()
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)
  await context.close()
})
