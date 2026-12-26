import type { Page } from '@playwright/test'
import { Secret, TOTP } from 'otpauth'

export const PASSWORD = 'demo-parola-2026'
/** Signs in a demo user. For the admin pass the secret kept from the first enrolment, or let it enrol. */
export async function signIn(page: Page, email: string, knownSecret?: string): Promise<string | undefined> {
  await page.goto('/login')
  await page.getByLabel('Имейл').fill(email)
  await page.getByLabel('Парола').fill(PASSWORD)
  await page.getByRole('button', { name: 'Вход' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
  if (!/\/login\//.test(page.url())) return undefined
  const secret = page.url().endsWith('/enroll') ? (await page.getByTestId('totp-secret').innerText()).trim() : knownSecret
  if (!secret) throw new Error('second factor already enrolled: pass its secret or reseed')
  await page.getByLabel('Код от приложението').fill(new TOTP({ secret: Secret.fromBase32(secret) }).generate())
  await page.getByRole('button', { name: 'Продължи' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  return secret
}
