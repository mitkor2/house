/**
 * Draws the pages of src/app in the browser with data prepared by PHP (php/src/pages).
 * A page stays the async function it is in Next: its calls to @/server/* read the prepared data, its server actions post to /_action.
 */
import { createRoot, type Root } from 'react-dom/client'
import { cloneElement, Component, Fragment, isValidElement, startTransition, type ReactNode } from 'react'
import { layouts, notFoundPrefixes, notFounds, routes } from 'hc:routes'
import { payload, setPayload, type Payload } from './data'
import { bump, setLoader } from './nav'
import { NotFoundSignal } from './next/navigation'
import RouteError from '@/app/error'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (props: any) => any
const isAsync = (t: unknown): t is AnyFn => typeof t === 'function' && t.constructor.name === 'AsyncFunction'

/** Runs async components (server components in Next) and puts what they return in their place. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve))
  if (!isValidElement<Record<string, unknown>>(node)) return node
  if (isAsync(node.type)) return <Fragment key={node.key}>{await resolve(await node.type(node.props))}</Fragment>
  const next: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node.props)) {
    if (k === 'children' || isValidElement(v) || (Array.isArray(v) && v.some(isValidElement))) {
      const r = await resolve(v as ReactNode)
      next[k] = r
    }
  }
  const { children, ...rest } = next
  if (children === undefined) return Object.keys(rest).length ? cloneElement(node, rest) : node
  // Static children keep their positions, so React does not ask them for keys.
  return Array.isArray(children) ? cloneElement(node, rest, ...(children as ReactNode[])) : cloneElement(node, rest, children as ReactNode)
}

class Boundary extends Component<{ children: ReactNode; id: number }, { failed: boolean; id: number }> {
  state = { failed: false, id: this.props.id }
  static getDerivedStateFromError() { return { failed: true } }
  static getDerivedStateFromProps(p: { id: number }, s: { id: number }) { return p.id === s.id ? null : { failed: false, id: p.id } }
  render() { return this.state.failed ? <RouteError retry={() => location.reload()} error={new Error('render')} /> : this.props.children }
}

let root: Root | undefined
let draw = 0
/** `commit` changes the address together with the page, not while its parts are still loading. */
async function show(p: Payload, commit?: () => void) {
  setPayload(p)
  const id = ++draw
  const params = Promise.resolve(p.params)
  const searchParams = Promise.resolve(p.query)
  let title: string | null = null
  let node: ReactNode
  const wrap = async (inner: ReactNode, chain: number[]) => {
    for (const i of [...chain].reverse()) { const L = (await layouts[i]!()).default as AnyFn; inner = <L params={params}>{inner}</L> }
    return resolve(inner)
  }
  const route = p.route ? routes[p.route] : undefined
  const missing = async () => {
    const at = route?.notFound ?? notFoundFor(p.path)
    const mod = await notFounds[at]!()
    const N = mod.default as AnyFn
    const own = (mod as { metadata?: { title?: unknown } }).metadata?.title
    title = typeof own === 'string' ? own : 'Не е намерено'
    return wrap(<N />, [])
  }
  if (p.error === 'error') node = <RouteError retry={() => location.reload()} error={new Error('server')} />
  else if (p.error || !route) node = await missing()
  else {
    try {
      const mod = await route.page()
      const Page = mod.default as AnyFn
      const meta = mod.generateMetadata ? await mod.generateMetadata({ params, searchParams }) : mod.metadata
      title = typeof meta?.title === 'string' ? meta.title : meta?.title?.absolute ?? null
      node = await wrap(<Page params={params} searchParams={searchParams} />, route.layouts)
    } catch (e) {
      if (!(e instanceof NotFoundSignal)) throw e
      node = await missing()
    }
  }
  if (id !== draw) return
  commit?.()
  document.title = title ? `${title} | House Check` : 'House Check'
  root ??= createRoot(document.getElementById('root')!)
  startTransition(() => root!.render(<Boundary id={id}>{node}</Boundary>))
  bump()
}
function notFoundFor(path: string): number {
  let best = 0, len = -1
  notFoundPrefixes.forEach((prefix, i) => { if ((path === prefix || path.startsWith(`${prefix}/`) || prefix === '') && prefix.length > len) { best = i; len = prefix.length } })
  return best
}
/** Loads a page's data; `push` also changes the address. Falls back to a normal page load when anything is unusual. */
setLoader(async (url, mode) => {
  const to = new URL(url, location.href)
  if (to.origin !== location.origin) { location.assign(to); return }
  let res: Response
  try { res = await fetch(to, { headers: { 'x-hc-data': '1' }, credentials: 'same-origin', cache: 'no-store' }) } catch (e) { if (mode === 'refresh') return; throw e }
  if (!res.headers.get('content-type')?.includes('application/json')) { location.assign(to); return }
  const p = JSON.parse(await res.text()) as Payload & { redirect?: string }
  if (p.redirect) {
    const next = new URL(p.redirect, location.href)
    if (next.origin !== location.origin) { location.assign(next); return }
    if (mode === 'refresh' && next.href === location.href) return
    return (await import('./nav')).load(next.href, mode === 'push' ? 'push' : 'replace')
  }
  await show(p, () => { if (mode === 'push') history.pushState(null, '', to); else if (mode === 'replace') history.replaceState(null, '', to) })
  if (mode === 'push') { if (to.hash) document.getElementById(to.hash.slice(1))?.scrollIntoView(); else scrollTo(0, 0) }
})
addEventListener('popstate', () => { void import('./nav').then((n) => n.load(location.href, 'pop')) })
void show(payload())
