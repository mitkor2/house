/** Builds the browser part of the hosting copy into php/public. `node web/build.mjs [--watch] [--dev]` */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import { siteParts } from './site-parts.mjs'

const root = path.resolve(import.meta.dirname, '..')
const app = path.join(root, 'src/app')
const out = path.resolve(process.env.HC_PUBLIC ?? path.join(root, 'php/public'))
const dev = process.argv.includes('--dev')
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = walk(app)
const urlOf = (dir) => { const u = path.relative(app, dir).split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s)).join('/'); return u ? `/${u}` : '' }
const resolveFile = (p) => [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`].find((f) => existsSync(f) && /\.\w+$/.test(f))

/** Every page with its layouts (outermost first; the root one only holds <html>) and nearest not-found. */
function routesModule() {
  const layoutFiles = files.filter((f) => f.endsWith('/layout.tsx') && path.dirname(f) !== app)
  const nf = files.filter((f) => f.endsWith('/not-found.tsx')).sort((a, b) => a.length - b.length)
  const pages = files.filter((f) => f.endsWith('/page.tsx') && !f.includes('/(site)/page') && !f.includes('/dev/'))
  const up = (f) => { const r = []; for (let d = path.dirname(f); d.startsWith(app); d = path.dirname(d)) r.push(d); return r }
  const imp = (f) => `() => import(${JSON.stringify(f)})`
  return `export const layouts = [${layoutFiles.map(imp)}]
export const notFounds = [${nf.map(imp)}]
export const notFoundPrefixes = ${JSON.stringify(nf.map((f) => urlOf(path.dirname(f))))}
export const routes = {${pages.map((f) => {
    const dirs = up(f)
    const ls = layoutFiles.map((l, i) => [i, dirs.indexOf(path.dirname(l))]).filter(([, n]) => n >= 0).sort((a, b) => b[1] - a[1]).map(([i]) => i)
    const n = nf.map((x, i) => [i, dirs.indexOf(path.dirname(x))]).filter(([, k]) => k >= 0).sort((a, b) => a[1] - b[1])[0][0]
    return `${JSON.stringify(urlOf(path.dirname(f)) || '/')}: { page: ${imp(f)}, layouts: ${JSON.stringify(ls)}, notFound: ${n} }`
  }).join(',\n')}}`
}
/** Names a module exports, read from its source. */
function exportsOf(file) {
  const s = readFileSync(file, 'utf8')
  const fns = [...s.matchAll(/^export (?:async )?function (\w+)/gm)].map((m) => m[1])
  const consts = [...s.matchAll(/^export (?:const|class) (\w+)/gm)].map((m) => m[1])
  return { fns, consts }
}
/** Server actions post to PHP under "<file>.<function>". */
const actions = (id, fns) => ({ contents: `import { serverAction } from ${JSON.stringify(path.join(root, 'web/runtime/action.ts'))}\n` + fns.map((n) => `export const ${n} = serverAction(${JSON.stringify(`${id}.${n}`)})`).join('\n'), loader: 'js', resolveDir: root })
const next = (f) => path.join(root, 'web/runtime/next', f)
const plugin = {
  name: 'hc',
  setup(b) {
    b.onResolve({ filter: /^hc:routes$/ }, () => ({ path: 'routes', namespace: 'hc' }))
    b.onLoad({ filter: /.*/, namespace: 'hc' }, () => ({ contents: routesModule(), loader: 'js', resolveDir: root }))
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: next('link.tsx') }))
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: next('navigation.ts') }))
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: next('misc.tsx') }))
    b.onResolve({ filter: /^next\/image$/ }, () => ({ path: next('image.tsx') }))
    b.onResolve({ filter: /^(next\/(headers|cache|server)|server-only)$/ }, () => ({ path: next('empty.ts') }))
    b.onResolve({ filter: /^@\/generated\// }, () => ({ path: next('empty.ts') }))
    // Server code never reaches the browser: only its names do.
    // The hosting copy always takes requests through the form (SITE_BOOKING is for the static export).
    b.onResolve({ filter: /^@\/server\/env$/ }, () => ({ path: 'env', namespace: 'env' }))
    b.onLoad({ filter: /.*/, namespace: 'env' }, () => ({ contents: 'export const env = () => ({})', loader: 'js' }))
    b.onResolve({ filter: /^@\/server\// }, (a) => ({ path: a.path.slice('@/server/'.length), namespace: 'server' }))
    b.onLoad({ filter: /.*/, namespace: 'server' }, (a) => {
      const file = resolveFile(path.join(root, 'src/server', a.path))
      if (!file) return { errors: [{ text: `@/server/${a.path} does not exist` }] }
      const { fns, consts } = exportsOf(file)
      if (/^\s*['"]use server['"]/.test(readFileSync(file, 'utf8'))) return actions(`server/${a.path}`, fns)
      return {
        contents: `import { fromServer } from ${JSON.stringify(path.join(root, 'web/runtime/data.ts'))}\n`
          + [...fns, ...consts].map((n) => `export const ${n} = /* @__PURE__ */ fromServer(${JSON.stringify(a.path)}, ${JSON.stringify(n)})`).join('\n'),
        loader: 'js', resolveDir: root,
      }
    })
    b.onLoad({ filter: /\/src\/app\/.*\.tsx?$/ }, (a) => {
      const s = readFileSync(a.path, 'utf8')
      if (!/^\s*['"]use server['"]/.test(s)) return undefined
      const id = path.relative(app, a.path).replace(/\.tsx?$/, '')
      const { fns } = exportsOf(a.path)
      return actions(id, fns)
    })
  },
}

mkdirSync(out, { recursive: true })
for (const f of readdirSync(out)) if (/^(app|chunk|style|font)-/.test(f)) rmSync(path.join(out, f))
const r = await build({
  entryPoints: { app: path.join(root, 'web/runtime/index.tsx') }, outdir: out, bundle: true, splitting: true, format: 'esm', target: ['es2022', 'safari16'], jsx: 'automatic', jsxDev: false,
  minify: !dev, sourcemap: dev ? 'inline' : false, metafile: true, entryNames: 'app-[hash]', chunkNames: 'chunk-[hash]', charset: 'utf8', legalComments: 'none', keepNames: false,
  define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"', 'process.env': '{}' }, plugins: [plugin], alias: { '@': path.join(root, 'src') }, logLevel: 'warning', absWorkingDir: root,
})
// Chunks loaded with import() have an entryPoint as well.
const js = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint === 'web/runtime/index.tsx')[0]

// Styles: the same Tailwind source; the font that next/font served comes from a file next to it.
const fonts = [['Regular', 400], ['SemiBold', 600], ['Bold', 700]].map(([n, w]) => {
  const src = path.join(app, `fonts/ManropeBG-${n}.ttf`)
  const name = `font-${n}-${createHash('sha256').update(readFileSync(src)).digest('hex').slice(0, 8)}.ttf`
  cpSync(src, path.join(out, name))
  return `@font-face{font-family:Manrope;font-weight:${w};font-display:swap;src:url(/${name})}`
}).join('')
const tmp = path.join(out, 'style-tmp.css')
execFileSync(process.execPath, [path.join(root, 'web/css.mjs'), tmp], { stdio: 'inherit' })
const css = `${fonts}:root{--font-manrope:Manrope}${readFileSync(tmp, 'utf8')}`
const cssName = `style-${createHash('sha256').update(css).digest('hex').slice(0, 8)}.css`
writeFileSync(tmp, css)
renameSync(tmp, path.join(out, cssName))
if (out !== path.join(root, 'php/public')) for (const f of ['index.php', '.htaccess', '.user.ini']) cpSync(path.join(root, 'php/public', f), path.join(out, f))
for (const f of ['brand', 'icons', 'sw.js', 'manifest.webmanifest']) cpSync(path.join(root, 'public', f), path.join(out, f), { recursive: true })
const chunks = readdirSync(out).filter((f) => /^(app|chunk|style|font)-/.test(f)).map((f) => `/${f}`)
writeFileSync(path.join(out, 'assets.php'), `<?php return ['js' => '/${path.basename(js)}', 'css' => '/${cssName}', 'all' => [${chunks.map((c) => `'${c}'`).join(', ')}]];\n`)
writeFileSync(path.join(out, 'site-parts.php'), await siteParts(root))
console.log(`built ${chunks.length} files, entry ${Math.round(r.metafile.outputs[js].bytes / 1024)} KB`)
