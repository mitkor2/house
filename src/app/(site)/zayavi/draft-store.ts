import { draftSchema, EMPTY_DRAFT, type RequestDraft } from '@/domain/request-form'

/** The form lives in this tab only: it survives back and refresh and is gone when the tab closes. */
export type Done = { number: string; trackPath: string; grossCents: number | null }
type State = { draft: RequestDraft; done: Done | null }
const KEY = 'hc_request'
const INITIAL: State = { draft: EMPTY_DRAFT, done: null }

let state: State | null = null
const listeners = new Set<() => void>()
const read = (): State => {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<State> | null
    const draft = draftSchema.safeParse({ ...EMPTY_DRAFT, ...raw?.draft })
    return { draft: draft.success ? draft.data : EMPTY_DRAFT, done: raw?.done ?? null }
  } catch {
    return INITIAL
  }
}
const write = (next: State) => {
  state = next
  try { sessionStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: the form still works until a refresh */ }
  for (const l of listeners) l()
}
export const store = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
  get: () => (state ??= read()),
  server: () => INITIAL,
  patch: (p: Partial<RequestDraft>) => write({ ...store.get(), draft: { ...store.get().draft, ...p } }),
  finish: (done: Done) => write({ draft: EMPTY_DRAFT, done }),
}
