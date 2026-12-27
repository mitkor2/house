import { revive, tag } from './data'
import { load } from './nav'
import { OldPageError } from './next/navigation'

const FAILED = { ok: false, code: 'unexpected', error: 'Нещо се обърка. Опитайте отново.' }
/** A server action: runs php/src/actions/*, then follows its redirect or refreshes the page it changed. */
export function serverAction(id: string) {
  return async (...args: unknown[]) => {
    const res = await fetch('/_action', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, args: args.map((a) => tag(a) ?? null) }) })
    const text = await res.text()
    let r: { value?: unknown; redirect?: string; refresh?: boolean; ok?: boolean; error?: string; code?: string }
    try { r = JSON.parse(text) } catch { return FAILED }
    if (r.code === 'old_page') throw new OldPageError(id)
    if (!res.ok) return r.error ? r : FAILED
    if (r.redirect) { await load(r.redirect, 'push'); return null }
    if (r.refresh) await load(location.href, 'refresh')
    return revive(r.value ?? undefined)
  }
}
