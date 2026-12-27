export type Payload = { route: string | null; params: Record<string, string>; path: string; query: Record<string, string>; data: Record<string, unknown>; error?: string }

/** `$d` is a date (php/src/core/json.php). */
export function revive(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revive)
  if (!v || typeof v !== 'object') return v
  const o = v as Record<string, unknown>
  if (typeof o.$d === 'string' && Object.keys(o).length === 1) return new Date(o.$d)
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, revive(x)]))
}
export function tag(v: unknown): unknown {
  if (v instanceof Date) return { $d: v.toISOString() }
  if (v instanceof FormData) return { $f: [...v.entries()].map(([k, x]) => [k, typeof x === 'string' ? x : '']) }
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : tag(x)))
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, tag(x)]))
}
let current: Payload | undefined
export const payload = () => (current ??= revive(JSON.parse(document.getElementById('hc-data')!.textContent!)) as Payload)
export const setPayload = (p: Payload) => { current = p.data === payload().data ? p : (revive(p) as Payload) }

/** What a page gets when it calls `fn` of @/server/<module>. PHP sends it under "module.fn" or "module.fn(firstArgument)". */
export function fromServer(module: string, fn: string) {
  return async (...args: unknown[]) => {
    const { data } = payload()
    const [plain, exact] = [`${module}.${fn}`, `${module}.${fn}(${String(args[0])})`]
    if (exact in data) return data[exact]
    if (plain in data) return data[plain]
    throw new Error(`PHP page sent no "${plain}"`)
  }
}
