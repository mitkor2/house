/**
 * Runs a TypeScript script against a running PHP copy (scripts/php-dev.sh): the usual imports, every @/server/* and @/domain/* function answered by PHP.
 * node scripts/php-run.mjs [port] tests/e2e/seed-screens.ts [arguments]   (without a port: the environment of .data/php-<port>/env.sh must be loaded)
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import { phpModule, resolvePhp } from '../tests/php/resolve.mjs'

const root = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const port = /^\d+$/.test(args[0] ?? '') ? args.shift() : null
const [script, ...rest] = args
if (!script) throw new Error('usage: node scripts/php-run.mjs [port] file.ts [arguments]')
const env = port
  ? Object.fromEntries(execFileSync('bash', ['-c', '. "$1" && env -0', '-', path.join(root, `.data/php-${port}/env.sh`)], { encoding: 'utf8' }).split('\0').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  : process.env
if (!env.HC_BRIDGE_PORT) throw new Error('HC_BRIDGE_PORT is missing: give the port of a copy started with scripts/php-dev.sh')

// Inside the project, so that packages are found from there.
const dir = path.join(root, '.data/php-run')
mkdirSync(dir, { recursive: true })
const outfile = path.join(dir, `${path.basename(script, '.ts')}-${process.pid}.mjs`)
await build({
  entryPoints: [path.resolve(script)], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', logLevel: 'warning', absWorkingDir: root,
  plugins: [{
    name: 'php-bridge',
    setup(b) {
      b.onResolve({ filter: /^(@\/|\.|server-only$)/ }, (a) => {
        const to = resolvePhp(a.path, a.namespace === 'php' ? `php:${a.importer}` : a.importer)
        return to?.startsWith('php:') ? { path: to.slice(4), namespace: 'php' } : to ? { path: to } : undefined
      })
      b.onLoad({ filter: /.*/, namespace: 'php' }, (a) => ({ contents: phpModule(`php:${a.path}`), loader: 'ts', resolveDir: root }))
    },
  }],
})
// The TypeScript helpers read the names of the Node server.
const r = spawnSync(process.execPath, [outfile, ...rest], {
  stdio: 'inherit', cwd: root,
  env: { ...env, APP_SECRET: env.HC_APP_SECRET, APP_URL: env.HC_APP_URL, SITE_URL: env.HC_SITE_URL ?? '', DATABASE_URL: env.HC_TEST_URL, STORAGE_DRIVER: 'local', LOCAL_STORAGE_DIR: env.HC_STORAGE_DIR, MAIL_DRIVER: 'file' },
})
rmSync(outfile, { force: true })
process.exit(r.status ?? 1)
