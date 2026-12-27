import 'dotenv/config'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitest/config'

const root = import.meta.dirname
/** Test helpers that stay TypeScript: they prepare data or describe errors, the code under test is PHP. */
const LOCAL = /^server\/(crypto|env|errors|log|seed\/.*)$/
const file = (p: string) => ['.ts', '.tsx', '/index.ts'].map((x) => path.join(root, 'src', p + x)).find(existsSync)!

/** Tests import the usual names; functions of src/domain and src/server are answered by php/src. */
const php = {
  name: 'php-bridge', enforce: 'pre' as const,
  resolveId(id: string, importer?: string) {
    if (id === 'server-only') return path.join(root, 'tests/server-only.ts')
    if (id.startsWith('@/generated/prisma/')) return path.join(root, 'src/generated/prisma-mysql/client.ts')
    if (!id.startsWith('@/')) return null
    const p = id.slice(2)
    if (p === 'server/db') return path.join(root, 'tests/php/db.ts')
    if (p === 'server/queue') return path.join(root, 'tests/php/queue.ts')
    const fromTest = importer?.startsWith(path.join(root, 'tests/')) || importer?.startsWith('\0php:')
    if (fromTest && /^(domain|server)\//.test(p) && !LOCAL.test(p)) return `\0php:${p}.ts`
    return file(p) ?? null
  },
  load(id: string) {
    if (!id.startsWith('\0php:')) return null
    const p = id.slice(5, -3)
    const src = readFileSync(file(p), 'utf8')
    const isFn = [...src.matchAll(/^export (?:async )?function (\w+)|^export const (\w+)(?::[^=]*)? = (?:async )?(?:<[^>]*>)?\(/gm)].map((m) => (m[1] ?? m[2])!)
    const rest = [...src.matchAll(/^export (?:const|class) (\w+)/gm)].map((m) => m[1]!).filter((n) => !isFn.includes(n))
    const how = p.startsWith('domain/') ? 'callSync' : 'call'
    return `import { ${how} } from ${JSON.stringify(path.join(root, 'tests/php/bridge.ts'))}\n`
      + isFn.map((n) => `export const ${n} = (...a) => ${how}(${JSON.stringify(`${p}.${n}`)}, ...a)`).join('\n') + '\n'
      // Constants and zod schemas come from TypeScript; PHP has its own copy, compared in tests/php.
      + (rest.length ? `export { ${rest.join(', ')} } from ${JSON.stringify(file(p))}\n` : '')
  },
}
const common = { globalSetup: ['tests/php/global-setup.ts'], setupFiles: ['tests/php/isolate.ts'], fileParallelism: false, testTimeout: 30_000 }
/** Tests that look inside the Node server (its own mocks) have a twin in tests/php instead. */
const exclude: string[] = []
export default defineConfig({ plugins: [php], test: { ...common, include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/php/**/*.test.ts'], exclude } })
