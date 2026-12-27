import 'dotenv/config'
import { defineConfig } from 'vitest/config'
import { phpModule, resolvePhp } from './tests/php/resolve.mjs'

/** Tests import the usual names; functions of src/domain and src/server are answered by php/src. */
const php = {
  name: 'php-bridge', enforce: 'pre' as const,
  resolveId(id: string, importer?: string) {
    const to = resolvePhp(id, importer?.startsWith('\0php:') ? importer.slice(1) : importer)
    return to?.startsWith('php:') ? `\0${to}.ts` : to
  },
  load(id: string) { return id.startsWith('\0php:') ? phpModule(id.slice(1, -3)) : null },
}
const common = { globalSetup: ['tests/php/global-setup.ts'], setupFiles: ['tests/php/isolate.ts'], fileParallelism: false, testTimeout: 30_000 }
/** Tests that look inside the Node server (its own mocks) have a twin in tests/php instead. */
const exclude: string[] = [
  'tests/unit/csp.test.ts', // tests/php/csp.test.ts: no inline scripts, so no nonce
  'tests/unit/ai-suggest.test.ts', // tests/php/ai-suggest.test.ts: mocks the settings
  // Mocks of scheduling, messaging, storage and the mail provider: the twins use the real ones and look at the database, the folder of mails and the store.
  'tests/integration/calls-outcomes.test.ts', 'tests/integration/site-requests.test.ts', 'tests/integration/messaging-delivery.test.ts', 'tests/integration/privacy-erasure.test.ts',
  'tests/unit/report-html.test.ts', // tests/php/report-html.test.ts: mPDF needs other HTML
  'tests/integration/report-flow.test.ts', // tests/php/report-flow.test.ts: mocks notify, reads files
  'tests/integration/review-approval.test.ts', // tests/php/review-approval.test.ts: mocks notify and the version
]
export default defineConfig({ plugins: [php], test: { ...common, include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/php/**/*.test.ts'], exclude } })
