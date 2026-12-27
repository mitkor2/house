/** Which file answers an import when TypeScript runs against PHP. Shared by vitest.php.config.ts and scripts/php-run.mjs. */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
/** Stays TypeScript: test helpers that prepare data or describe errors, and what only ever runs on the engineer's device. */
const LOCAL = /^(server\/(crypto|env|errors|log|seed\/.*)|domain\/(annotations|form-errors|checklist\/(rooms|format|number-input)))$/
const ENTRY = /^app\/(.*\/)?(actions|route)$/
/** @param {string} p @returns {string} */
const file = (p) => /** @type {string} */ (['.ts', '.tsx', '/index.ts', '/index.tsx'].map((x) => path.join(root, 'src', p + x)).find(existsSync))

/**
 * A file, `php:<module>` for a module answered by PHP, or null for "not ours".
 * @param {string} id @param {string | undefined} importer absolute file or `php:…` @returns {string | null}
 */
export function resolvePhp(id, importer) {
  if (id === 'server-only') return path.join(root, 'tests/server-only.ts')
  if (id.startsWith('@/generated/prisma/')) return path.join(root, 'src/generated/prisma-mysql/client.ts')
  // What Vite says when a test imports a computed address.
  if (importer === path.join(root, 'index.html')) importer = path.join(root, 'tests/integration/')
  // Also inside src/server: a constant taken from a server module must not open PostgreSQL.
  // Server actions and route handlers go through PHP as well; authorization.test.ts loads them by absolute path.
  if (id.startsWith(path.join(root, 'src/')) && importer?.startsWith(path.join(root, 'tests/integration/'))) id = `@/${path.relative(path.join(root, 'src'), id).replace(/\.tsx?$/, '')}`
  const p = id.startsWith('@/') ? id.slice(2) : id.startsWith('.') && importer ? path.relative(path.join(root, 'src'), path.resolve(path.dirname(importer), id)) : ''
  if (p === 'server/db') return path.join(root, 'tests/php/db.ts')
  if (p === 'server/queue') return path.join(root, 'tests/php/queue.ts')
  if (!id.startsWith('@/')) return null
  const fromTest = importer && (['tests/', 'scripts/'].some((d) => importer.startsWith(path.join(root, d))) || importer.startsWith('php:'))
  if (fromTest && p === 'server/storage') return path.join(root, 'tests/php/storage.ts')
  if (fromTest && ((/^(domain|server)\//.test(p) && !LOCAL.test(p)) || ENTRY.test(p))) return `php:${p}`
  return file(p) ?? null
}
/** Source of a `php:<module>` stand-in. @param {string} id @returns {string} */
export function phpModule(id) {
  const p = id.slice('php:'.length)
  const src = readFileSync(file(p), 'utf8')
  const isFn = [...src.matchAll(/^export (?:async )?function (\w+)|^export const (\w+)(?::[^=]*)? = (?:async )?(?:<[^>]*>)?(?:cache)?\(/gm)].map((m) => m[1] ?? m[2])
  const rest = [...src.matchAll(/^export (?:const|class) (\w+)/gm)].map((m) => m[1]).filter((n) => !isFn.includes(n))
  for (const m of src.matchAll(/^export \{ ([^}]+) \} from/gm)) rest.push(...m[1].split(', ').filter((n) => !n.startsWith('type ')))
  const how = /^domain\/|^server\/(messaging\/(templates|ics)|auth\/totp|rate-limit)$/.test(p) ? 'callSync' : 'call'
  // A function that returns a zod schema: only its verdict can cross the bridge.
  const at = p.replace(/^app\//, '')
  if (p.startsWith('app/') && p.endsWith('/route')) return `import { route } from ${JSON.stringify(path.join(root, 'tests/php/bridge.ts'))}\n`
    + isFn.map((n) => `export const ${n} = route('${n}', ${JSON.stringify(`/${at.replace(/\/route$/, '').replace(/\(\w+\)\//g, '')}`)})`).join('\n') + (rest.includes('dynamic') ? "\nexport const dynamic = 'force-dynamic'" : '')
  const wrap = (/** @type {string} */ n) => p.startsWith('app/') ? `call(${JSON.stringify(`action.${at}.${n}`)}, ...a)` : n.endsWith('Schema')
    ? `({ parse: (v) => ${how}(${JSON.stringify(`schema:${p}.${n}`)}, a, v), safeParse(v) { try { return { success: true, data: this.parse(v) } } catch (error) { return { success: false, error } } } })`
    : `${how}(${JSON.stringify(`${p}.${n}`)}, ...a)`
  return `import { ${how} } from ${JSON.stringify(path.join(root, 'tests/php/bridge.ts'))}\n`
    + isFn.map((n) => `export const ${n} = (...a) => ${wrap(n)}`).join('\n') + '\n'
    // Constants and zod schemas come from TypeScript; PHP has its own copy, compared in tests/php.
    + (rest.length ? `export { ${rest.join(', ')} } from ${JSON.stringify(file(p))}\n` : '')
}
