// Saves the public site as plain files for hosting without Node.js.
// Usage: node scripts/export-site.mjs <address of a running copy> <output folder>
// The copy must run with SITE_BOOKING=phone and SITE_URL set to the final address.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const [base, out] = process.argv.slice(2)
if (!base || !out) throw new Error('usage: export-site.mjs <base url> <folder>')
const files = new Map()
const load = async (url) => {
  const r = await fetch(new URL(url, base))
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}
/** Next's own file names become /assets/<name>. */
const asset = async (url) => {
  const clean = url.split('?')[0]
  const to = clean.startsWith('/_next/') ? `/assets/${path.basename(clean)}` : clean
  if (files.has(to)) return to
  files.set(to, null)
  let body = await load(clean)
  if (to.endsWith('.css')) {
    let css = body.toString()
    for (const [whole, u] of [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)])
      if (!u.startsWith('data:')) css = css.replaceAll(whole, `url(${await asset(new URL(u, new URL(clean, 'http://x')).pathname)})`)
    body = Buffer.from(css)
  }
  files.set(to, body)
  return to
}
const page = async (url) => {
  let html = (await load(url)).toString()
  html = html.replace(/<script\b[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*\bas="script"[^>]*>/g, '').replace(/ nonce="[^"]*"/g, '').replace(/ data-(?:precedence|dpl-id)="[^"]*"/g, '')
  if (/href="\/(zayavi|poveritelnost|obshti|login)/.test(html)) throw new Error(`${url}: a link needs the platform`)
  for (const u of new Set([...html.matchAll(/(?:href|src)="(\/(?:_next|brand|icons|favicon)[^"]*)"/g)].map((m) => m[1]))) html = html.replaceAll(`"${u}"`, `"${await asset(u)}"`)
  return Buffer.from(html)
}
for (const p of ['/', '/primeren-doklad']) files.set(path.posix.join(p, 'index.html'), await page(p))
await asset('/brand/logo.png')
const site = (await load('/sitemap.xml')).toString().match(/<loc>(https:\/\/[^/<]+)/)[1]
files.set('/sitemap.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc></url><url><loc>${site}/primeren-doklad</loc></url></urlset>\n`))
files.set('/robots.txt', Buffer.from(`User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`))
for (const [name, body] of files) {
  const to = path.join(out, name)
  await mkdir(path.dirname(to), { recursive: true })
  await writeFile(to, body)
  console.log(name, body.length)
}
