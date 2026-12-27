/*
 * Keeps the engineer's screens opening without a connection. Registered only under /engineer; other pages pass through.
 * Holds pages and static files. Inspection data lives in IndexedDB and is never touched here;
 * API responses are never cached.
 */
const PAGES = 'hc-pages'
const ASSETS = 'hc-assets'
const DEV = new URL(self.location.href).searchParams.has('dev')
const SLOW_MS = 6000
const KEEP_UNUSED_MS = 14 * 24 * 3600_000

const isPage = (path) => path === '/engineer' || path.startsWith('/engineer/')
/** Next puts its files in one folder, the hosting copy (web/build.mjs) next to the pages. Both have a hash in the name. */
const isBuilt = (path) => path.startsWith('/_next/static/') || /^\/(app|chunk|style|font)-[\w-]+\.(js|css|ttf)$/.test(path)
const isAsset = (path) => isBuilt(path) || path.startsWith('/brand/') || path.startsWith('/icons/') || path === '/manifest.webmanifest'
const isHashed = (path) => !DEV && isBuilt(path)

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Unknown caches of older worker versions. Pages and files keep their names, so an update loses nothing.
    for (const name of await caches.keys()) if (name.startsWith('hc-') && name !== PAGES && name !== ASSETS) await caches.delete(name)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && isPage(url.pathname)) e.respondWith(openPage(e, url.pathname))
  // The logo leads to /home, which only redirects.
  else if (request.mode === 'navigate' && url.pathname === '/home') e.respondWith(fetch(request).catch(() => Response.redirect('/engineer')))
  else if (isAsset(url.pathname)) e.respondWith(openAsset(e, url))
  // Everything else (API, router data) goes to the network untouched.
})

const cachedPage = async (path) => (await caches.open(PAGES)).match(path)

/** Network first; the saved copy when there is no connection, the server is down or the signal is too weak. */
async function openPage(e, path) {
  const network = fetch(e.request).then((res) => {
    if (res.status >= 500) throw new Error('server')
    return res
  })
  network.catch(() => {})
  try {
    const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS)).then(async () => (await cachedPage(path)) ?? network)
    return await Promise.race([network, slow])
  } catch {
    return (await cachedPage(path)) ?? (await fetchAgain(e.request)) ?? offlineNotice()
  }
}
/** A 5xx page of ours is still better than nothing. */
const fetchAgain = (request) => fetch(request).catch(() => null)
const offlineNotice = () =>
  new Response(
    '<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Няма връзка | House Check</title>' +
      '<body style="font:1.1rem/1.5 system-ui,sans-serif;color:#0b2239;background:#faf7f3;margin:0;padding:2rem 1.25rem"><h1 style="font-size:1.5rem">Няма връзка</h1>' +
      '<p>Тази страница още не е отваряна на това устройство. Записаните огледи са в „Моите огледи“.</p>' +
      '<p><a style="color:#0b2239;font-weight:600;display:inline-block;padding:.75rem 0" href="/engineer">Моите огледи</a></p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )

async function openAsset(e, url) {
  const cache = await caches.open(ASSETS)
  const key = url.pathname + url.search
  const hit = await cache.match(key)
  if (hit && isHashed(url.pathname)) return hit
  try {
    const res = await fetch(e.request)
    if (res.ok && res.status === 200) e.waitUntil(cache.put(key, res.clone()))
    return res.ok ? res : hit ?? res
  } catch (err) {
    if (hit) return hit
    throw err
  }
}

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'keep') return
  e.waitUntil((async () => {
    const { userId, page, others } = e.data
    await forgetOtherPerson(userId)
    const kept = []
    if (isPage(page) && (await keepPage(page))) kept.push(page)
    e.ports[0]?.postMessage({ kept })
    // After a sign-out the other inspections on this device need their pages back; existing copies are enough.
    for (const other of others) if (other !== page && isPage(other) && !(await cachedPage(other))) await keepPage(other)
    await dropUnusedAssets()
  })())
})

async function forgetOtherPerson(userId) {
  const cache = await caches.open(PAGES)
  const owner = await (await cache.match('/hc-owner'))?.text()
  if (owner === userId) return
  await caches.delete(PAGES)
  await (await caches.open(PAGES)).put('/hc-owner', new Response(userId))
}

/** Saves the page only together with every script, style and font it needs, so a saved page always works. */
async function keepPage(path) {
  try {
    const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' } })
    if (!res.ok || res.redirected || !res.headers.get('Content-Type')?.includes('text/html')) return Boolean(await cachedPage(path)) && !res.redirected
    const html = await res.clone().text()
    const needed = await keepAssets(assetUrls(html, '/'))
    await (await caches.open(PAGES)).put(path, res)
    await (await caches.open(PAGES)).put(`/hc-assets-of${path}`, Response.json(needed))
    return true
  } catch {
    // Offline or a file is missing: the older copy, if any, stays complete.
    return Boolean(await cachedPage(path))
  }
}

/** Follows links from the page to scripts and from them to lazy chunks, styles and fonts. */
async function keepAssets(first) {
  const cache = await caches.open(ASSETS)
  const seen = new Set()
  let queue = [...first, '/manifest.webmanifest', '/icons/icon-192.png', '/brand/logo-light-168.png', '/brand/logo-168.png']
  while (queue.length && seen.size < 1500) {
    const batch = [...new Set(queue)].filter((u) => !seen.has(u))
    queue = []
    for (let i = 0; i < batch.length; i += 6)
      await Promise.all(batch.slice(i, i + 6).map(async (u) => {
        seen.add(u)
        const { pathname } = new URL(u, self.location.origin)
        let res = isHashed(pathname) ? await cache.match(u) : undefined
        if (!res) {
          res = await fetch(u, { credentials: 'same-origin' })
          // A name found inside a script may be a leftover; a file the page itself lists must exist.
          if (!res.ok) {
            if (first.includes(u)) throw new Error('missing asset')
            seen.delete(u)
            return
          }
          await cache.put(u, res.clone())
        }
        if (/\.(js|css)$/.test(pathname)) queue.push(...assetUrls(await res.text(), pathname))
      }))
  }
  return [...seen]
}

function assetUrls(text, from) {
  const out = new Set()
  // Chunk names contain ~ - _ . and may carry a deployment query.
  for (const m of text.matchAll(/(?:\/_next\/)?static\/(?:immutable\/)?(?:chunks|css|media)\/[\w.~\-/%[\]()@]+?\.(?:js|css|woff2?|ttf|otf|png|jpe?g|svg|webp)(?:\?dpl=[\w-]+)?/g)) out.add(m[0].startsWith('/') ? m[0] : `/_next/${m[0]}`)
  if (!from.startsWith('/_next/')) for (const m of text.matchAll(/["'(]\.?\/((?:app|chunk|style|font)-[\w-]+\.(?:js|css|ttf))["')]/g)) out.add(`/${m[1]}`)
  if (from.endsWith('.css'))
    for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      const u = new URL(m[1], new URL(from, self.location.origin))
      if (u.origin === self.location.origin && isAsset(u.pathname)) out.add(u.pathname + u.search)
    }
  return [...out]
}

/** Files of earlier versions go once no saved page needs them and two weeks have passed. */
async function dropUnusedAssets() {
  const pages = await caches.open(PAGES)
  const used = new Set()
  for (const req of await pages.keys())
    if (new URL(req.url).pathname.startsWith('/hc-assets-of')) for (const u of await (await pages.match(req)).json()) used.add(u)
  const assets = await caches.open(ASSETS)
  for (const req of await assets.keys()) {
    const u = new URL(req.url)
    if (used.has(u.pathname + u.search)) continue
    const age = Date.now() - Date.parse((await assets.match(req))?.headers.get('Date') ?? '')
    if (!(age < KEEP_UNUSED_MS)) await assets.delete(req)
  }
}
