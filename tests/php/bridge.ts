/** Calls PHP functions for the tests. `call` waits in the background, `callSync` blocks: the domain functions are plain functions in TypeScript. */
import { Worker } from 'node:worker_threads'
import { ZodError } from 'zod'
import { EditError } from '../../src/domain/checklist/edit'
import { AppError } from '../../src/server/errors'
import { revive, tag } from '../../web/runtime/data'

type Answer = { value?: unknown; error?: { kind: string; status?: number; message?: string; code?: string; fields?: Record<string, string>; to?: string }; effects: [string, unknown[]][]; cookies: Record<string, string>; cookieOptions?: unknown }
/** What the next calls see as the browser: cookies are updated by what PHP sets. */
export const browser: { cookies: Record<string, string>; headers: Record<string, string>; ip: string } = { cookies: {}, headers: {}, ip: '127.0.0.1' }
export const resetBrowser = () => Object.assign(browser, { cookies: {}, headers: {}, ip: '127.0.0.1' })

const url = () => `http://127.0.0.1:${process.env.HC_BRIDGE_PORT}/`
const isTx = (a: unknown) => !!a && typeof a === 'object' && '$queryRaw' in a
type Web = { get: (k: string) => { value: string } | undefined; set: (k: string, v: string, o?: unknown) => void; delete: (k: string) => void }
/** A test that mocks next/headers keeps its cookies and headers there: PHP gets them and writes back to them. */
async function mockedWeb(): Promise<{ jar?: Web; headers: Record<string, string> }> {
  try {
    const h = (await import('next/headers')) as unknown as { cookies: () => Promise<Web>; headers?: () => Promise<Headers> }
    return { jar: await h.cookies(), headers: 'headers' in h ? Object.fromEntries(await h.headers!()) : {} }
  } catch { return { headers: {} } }
}
const NAMES = ['hc_session', '__Host-hc_session']
/** Functions whose option object became plain arguments in PHP. */
const PLAIN: Record<string, string[]> = { 'server/workflow/transition.transition': ['requestId', 'to', 'actor', 'note', 'data'], 'server/audit.audit': ['actorId', 'action', 'entity', 'entityId', 'details'] }
const body = (fn: string, given: unknown[]) => {
  const o = given.find((a) => !isTx(a)) as Record<string, unknown>
  const args = PLAIN[fn] && typeof o === 'object' ? PLAIN[fn].map((k) => o[k] ?? (k === 'data' || k === 'details' ? {} : null)) : given
  // PHP keeps its own transaction, so a Prisma client given as an argument is left out.
  const strip = (a: unknown): unknown => (a && typeof a === 'object' && Object.getPrototypeOf(a) === Object.prototype ? Object.fromEntries(Object.entries(a).filter(([, v]) => !isTx(v))) : a)
  return JSON.stringify({ fn, args: args.filter((a) => !isTx(a)).map((a) => (typeof a === 'bigint' ? Number(a) : tag(strip(a)) ?? null)), cookies: browser.cookies, headers: browser.headers, ip: browser.ip })
}
function open(text: string): Answer {
  let a: Answer
  try { a = JSON.parse(text) as Answer } catch { throw new Error(`PHP answered: ${text.slice(0, 600)}`) }
  for (const [k, v] of Object.entries(a.cookies ?? {})) { if (v) browser.cookies[k] = v; else delete browser.cookies[k] }
  return a
}
function value(a: Answer): unknown {
  const e = a.error
  if (!e) return revive(a.value) ?? undefined
  if (e.kind === 'app') throw new AppError(e.status as 400, e.message!, e.code)
  if (e.kind === 'edit') throw new EditError(e.message)
  if (e.kind === 'invalid') throw new ZodError(Object.entries(e.fields!).map(([p, message]) => ({ code: 'custom', path: p ? p.split('.') : [], message, input: undefined })))
  if (e.kind === 'redirect') throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;replace;${e.to};307;` })
  throw new Error(e.message)
}
/** `null` and `undefined` are one value in PHP: a function that returns nothing gives null here. */
const nullish = (v: unknown) => (v === undefined ? null : v)
export async function call(fn: string, ...args: unknown[]): Promise<unknown> {
  const { jar, headers } = await mockedWeb()
  if (jar) {
    browser.cookies = Object.fromEntries(NAMES.flatMap((n) => { const v = jar.get(n)?.value; return v ? [[n, v]] : [] }))
    browser.ip = headers['x-forwarded-for']?.split(',').at(-1)!.trim() || '127.0.0.1'
  }
  const a = open(await (await fetch(url(), { method: 'POST', body: body(fn, args) })).text())
  if (jar) for (const [k, v] of Object.entries(a.cookies ?? {})) { if (v) jar.set(k, v, a.cookieOptions); else jar.delete(k) }
  // A test that mocks the queue still sees what was put on it.
  const q = await import('@/server/queue')
  for (const [name, x] of a.effects ?? []) if (name === 'enqueue') await (q.enqueue as (...y: unknown[]) => unknown)(...(x as unknown[]))
  return nullish(value(a))
}

/** What `import { GET } from '@/app/…/route'` gives: the same Request goes through the PHP router. */
export const route = (method: string, pattern: string) => async (req?: Request, ctx?: { params: Promise<Record<string, string>> }) => {
  const params = (await ctx?.params) ?? {}
  const r = (await call('http', method, pattern.replace(/\[(\w+)\]/g, (_, k: string) => params[k]!), req ? Object.fromEntries(new URL(req.url).searchParams) : {},
    req ? Object.fromEntries(req.headers) : {}, req && method !== 'GET' ? Buffer.from(await req.arrayBuffer()).toString('base64') : '')) as { status: number; headers: Record<string, string>; body: string }
  return new Response([204, 304].includes(r.status) ? null : Buffer.from(r.body, 'base64'), { status: r.status, headers: r.headers })
}

let worker: Worker | undefined
const shared = new SharedArrayBuffer(4 + 32 * 1024 * 1024)
export function callSync(fn: string, ...args: unknown[]): unknown {
  worker ??= (() => {
    const w = new Worker(`const {parentPort,workerData}=require('worker_threads');const f=new Int32Array(workerData,0,1);const b=new Uint8Array(workerData,4);
      parentPort.on('message',async(m)=>{let t;try{t=await(await fetch(m.url,{method:'POST',body:m.body})).text()}catch(e){t=String(e)}
      const x=new TextEncoder().encode(t);b.set(x);Atomics.store(f,0,x.length+1);Atomics.notify(f,0)})`, { eval: true, workerData: shared })
    w.unref()
    return w
  })()
  const flag = new Int32Array(shared, 0, 1)
  Atomics.store(flag, 0, 0)
  worker.postMessage({ url: url(), body: body(fn, args) })
  if (Atomics.wait(flag, 0, 0, 20_000) === 'timed-out') throw new Error(`PHP did not answer: ${fn}`)
  const text = new TextDecoder().decode(new Uint8Array(shared, 4, flag[0]! - 1).slice())
  return nullish(value(open(text)))
}
