'use client'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { UserError } from '@/client/inspection/engine'
import type { InspectionActions, InspectionState, LocalPhoto } from '@/client/inspection/types'
import type { AnswerRecord, AnswerValue } from '@/domain/checklist/types'
import { AnswerIndex, type InspectionInput } from '@/domain/checklist/visibility'
import type { Status } from '@/domain/workflow'
import { setHash } from './route'

export type Draft = { text: string; label: string }
export type FindingSeed = { scope: string; questionKey?: string; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] }
type Ctx = {
  state: InspectionState
  actions: InspectionActions
  input: InspectionInput
  photoCounts: Record<string, number>
  readOnly: boolean
  answer: (scope: string, key: string) => AnswerRecord | undefined
  photos: (scope: string, questionKey?: string | null, entryId?: string | null) => LocalPhoto[]
  /** Read-modify-write that never loses a change made a moment ago. */
  update: (scope: string, key: string, fn: (prev: AnswerValue | null) => AnswerValue | null) => void
  /** Runs a store action; a failed write on the device is shown, never swallowed. */
  run: <T>(p: Promise<T>) => Promise<T | undefined>
  failure: string | null
  dismissFailure: () => void
  /** Typed text that could not be read as a number, kept until it is corrected. */
  drafts: Record<string, Draft>
  setDraft: (id: string, d: Draft | null) => void
  clearDrafts: (prefix: string) => void
  openFinding: (seed: FindingSeed) => void
  finding: FindingSeed | null
  closeFinding: () => void
  toast: string | null
  notify: (text: string) => void
  go: (hash: string) => void
}
const Context = createContext<Ctx | null>(null)
export function useCtx(): Ctx {
  const c = use(Context)
  if (!c) throw new Error('InspectionProvider is missing')
  return c
}

const EDITABLE: Status[] = ['scheduled', 'in_progress', 'returned']
const draftsKey = (id: string) => `hc-drafts-${id}`
function readDrafts(id: string): Record<string, Draft> {
  try { return JSON.parse(localStorage.getItem(draftsKey(id)) ?? '{}') as Record<string, Draft> } catch { return {} }
}

export function InspectionProvider({ state, actions, children }: { state: InspectionState; actions: InspectionActions; children: ReactNode }) {
  const [failure, setFailure] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => readDrafts(state.id))
  const [finding, setFinding] = useState<FindingSeed | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const recent = useRef(new Map<string, { value: AnswerValue | null }>())

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    try { localStorage.setItem(draftsKey(state.id), JSON.stringify(drafts)) } catch { /* private mode: drafts stay in memory */ }
  }, [drafts, state.id])

  const run = useCallback(async <T,>(p: Promise<T>): Promise<T | undefined> => {
    try { return await p } catch (e) { setFailure(e instanceof UserError ? e.message : 'Последната промяна не се записа на устройството. Проверете свободното място и опитайте отново.') }
  }, [])
  const input = useMemo<InspectionInput>(
    () => ({ checklist: state.checklist, context: state.context, packageLevel: state.packageLevel, rooms: state.rooms, answers: state.answers }),
    [state.checklist, state.context, state.packageLevel, state.rooms, state.answers],
  )
  const index = useMemo(() => new AnswerIndex(state.answers), [state.answers])
  const photoCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const p of state.photos) if (p.kind === 'photo') { const k = `${p.scope}|${p.questionKey}`; c[k] = (c[k] ?? 0) + 1 }
    return c
  }, [state.photos])

  const value: Ctx = {
    state, actions, input, photoCounts, failure, drafts, finding, toast, run,
    readOnly: !EDITABLE.includes(state.status),
    answer: (scope, key) => index.get(scope, key),
    photos: (scope, questionKey, entryId) =>
      state.photos.filter((p) => p.kind === 'photo' && p.scope === scope && (questionKey === undefined || p.questionKey === questionKey) && (entryId === undefined || p.entryId === entryId)),
    update: (scope, key, fn) => {
      const id = `${scope}|${key}`
      const last = recent.current.get(id)
      const entry = { value: fn(last ? last.value : (index.get(scope, key)?.value ?? null)) }
      recent.current.set(id, entry)
      const release = () => setTimeout(() => { if (recent.current.get(id) === entry) recent.current.delete(id) }, 300)
      void run(actions.setAnswer(scope, key, entry.value)).then(release)
    },
    dismissFailure: () => setFailure(null),
    setDraft: (id, d) => setDrafts((all) => {
      if (!d && !(id in all)) return all
      const { [id]: _old, ...rest } = all
      return d ? { ...rest, [id]: d } : rest
    }),
    clearDrafts: (prefix) => setDrafts((all) => {
      const keep = Object.entries(all).filter(([k]) => !k.startsWith(prefix))
      return keep.length === Object.keys(all).length ? all : Object.fromEntries(keep)
    }),
    openFinding: setFinding,
    closeFinding: () => setFinding(null),
    notify: setToast,
    go: setHash,
  }
  return <Context value={value}>{children}</Context>
}
