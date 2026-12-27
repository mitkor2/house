/** The public pages exist twice: React for Next and PHP templates for the hosting. Both must say and look the same. */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createElement, type ReactNode } from 'react'
import { prerenderToNodeStream } from 'react-dom/static'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import Layout, { generateMetadata } from '@/app/(site)/layout'
import Home from '@/app/(site)/page'
import Terms from '@/app/(site)/obshti-uslovia/page'
import Privacy from '@/app/(site)/poveritelnost/page'
import Sample from '@/app/(site)/primeren-doklad/page'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { db } from '@/server/db'
import { seedBase } from '@/server/seed/base'
import { siteParts } from '../../web/site-parts.mjs'
import { call } from './bridge'

vi.mock('next/link', () => ({ default: (p: Record<string, unknown>) => createElement('a', p) }))
vi.mock('next/image', () => ({ default: ({ unoptimized: _u, priority: _p, ...p }: Record<string, unknown>) => createElement('img', p) }))
beforeAll(async () => {
  await seedBase(db)
  const dir = process.env.HC_PUBLIC!
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'site-parts.php'), await siteParts(process.cwd()))
  writeFileSync(path.join(dir, 'assets.php'), "<?php return ['js' => '/app-x.js', 'css' => '/style-x.css', 'all' => []];")
})
afterAll(() => db.$disconnect())

const get = async (url: string, query: Record<string, unknown> = {}) => {
  const r = (await call('http', 'GET', url, query, {}, '')) as { status: number; headers: Record<string, string>; body: string }
  return { ...r, html: Buffer.from(r.body, 'base64').toString() }
}
/** One line per tag or text; the order of attributes and hints for the browser do not matter. */
const lines = (html: string) => html
  .replace(/<!--.*?-->|<link[^>]*>/g, '').replace(/&#x27;|&#039;/g, "'").match(/<[^>]+>|[^<]+/g)!
  .map((t) => (t.startsWith('</') || !t.startsWith('<') ? t.replace(/\s+/g, ' ').trim() : `${/^<[\w-]+/.exec(t)![0]} ${[...t.matchAll(/([\w:-]+)="([^"]*)"/g)].filter((m) => !['loading', 'style', 'decoding'].includes(m[1]!)).map((m) => `${m[1]}=${m[2]!.replaceAll('&amp;', '&')}`).sort().join(' ')}`))
  .filter(Boolean)
const body = (html: string) => lines(/<div class="flex min-h-dvh[\s\S]*<\/footer>/.exec(html)![0])
async function react(page: ReactNode) {
  const { prelude } = await prerenderToNodeStream(createElement(Layout, null, page))
  let out = ''
  for await (const c of prelude) out += c
  return out
}

it.each([['/', Home], ['/primeren-doklad', Sample], ['/obshti-uslovia', Terms], ['/poveritelnost', Privacy]] as const)('%s is the same page as in Next', async (url, Page) => {
  for (const months of [null, 24]) {
    await db.setting.upsert({ where: { key: 'retentionMonths' }, update: { value: months ?? 0 }, create: { key: 'retentionMonths', value: months ?? 0 } })
    if (!months) await db.setting.delete({ where: { key: 'retentionMonths' } })
    const r = await get(url)
    expect(r.status).toBe(200)
    expect(r.html).not.toContain('<script')
    const want = body(await react(createElement(Page as () => ReactNode)))
    expect(want.length).toBeGreaterThan(80)
    expect(body(r.html)).toEqual(want)
  }
})
it('tells search engines what each page is', async () => {
  const meta = await generateMetadata()
  const home = (await get('/')).html
  expect(home).toContain(`<title>${(meta.title as { absolute: string }).absolute}</title>`)
  expect(home).toContain(`<meta name="description" content="${meta.description}">`)
  expect(home).toContain(`<link rel="canonical" href="${new URL('/', meta.metadataBase!)}">`)
  for (const [url, title] of [['/zayavi', 'Заяви оглед'], ['/primeren-doklad', 'Примерен доклад']] as const) {
    const { html } = await get(url)
    expect(html).toContain(`<title>${title} | House Check</title>`)
    expect(html).toContain(`<link rel="canonical" href="${new URL(url, meta.metadataBase!)}">`)
    expect(html).not.toContain('noindex')
  }
  for (const url of ['/obshti-uslovia', '/poveritelnost', '/login']) expect((await get(url)).html, url).toContain('<meta name="robots" content="noindex">')
})
it('takes who referred the visitor along to the form', async () => {
  const { html } = await get('/', { ref: ' a"b ' })
  expect(html).toContain('href="/zayavi?ref=a%22b"')
  expect(html).toContain('href="/zayavi?paket=detailed&amp;ref=a%22b"')
  expect(html).toContain('href="/?ref=a%22b#paketi"')
  expect((await get('/primeren-doklad', { ref: 'x' })).html).not.toContain('href="/zayavi"')
  expect((await get('/', { ref: ['x'] })).status).toBe(200)
})
it('has robots.txt and sitemap.xml with the same rules', async () => {
  const text = (await get('/robots.txt')).html
  const r = robots()
  for (const d of (r.rules as { disallow: string[] }).disallow) expect(text).toContain(`Disallow: ${d}\n`)
  expect(text).toContain(`Sitemap: ${r.sitemap}\n`)
  expect([...(await get('/sitemap.xml')).html.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(sitemap().map((x) => x.url))
})
