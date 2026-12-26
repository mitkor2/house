import 'dotenv/config'
import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PORT ?? 3100)
const baseURL = process.env.APP_URL_E2E ?? `http://localhost:${port}`
/** Expects a seeded database. Starts the app and the worker unless E2E_NO_SERVER is set. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  workers: 1,
  use: { baseURL, locale: 'bg-BG', timezoneId: 'Europe/Sofia', trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_NO_SERVER ? undefined : [
    { command: `npx next start -p ${port}`, url: `${baseURL}/api/health`, reuseExistingServer: true, env: { APP_URL: baseURL } },
    { command: 'npm run worker', wait: { stdout: /worker ready/ }, env: { APP_URL: baseURL } },
  ],
})
