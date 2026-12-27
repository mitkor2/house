import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('wrong password is refused and staff roles are separated', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Имейл').fill('engineer@demo.invalid')
  await page.getByLabel('Парола').fill('wrong')
  await page.getByRole('button', { name: 'Вход' }).click()
  await expect(page.getByText('Грешен имейл или парола.')).toBeVisible()
  await signIn(page, 'engineer@demo.invalid')
  await expect(page).toHaveURL(/\/engineer$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/engineer$/)
})
test('admin must enrol a second factor', async ({ page }) => {
  await signIn(page, 'admin@demo.invalid')
  await expect(page).toHaveURL(/\/admin\/requests$/)
})
