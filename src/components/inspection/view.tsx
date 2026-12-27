'use client'
import { useEffect, useMemo } from 'react'
import type { UseInspection } from '@/client/inspection/types'
import { Notice } from '@/components/ui'
import { missing, progress } from '@/domain/checklist/completeness'
import { parseInput, type InputUnit } from '@/domain/checklist/number-input'
import { numberUnit } from '@/domain/checklist/types'
import { visibleScopes } from '@/domain/checklist/visibility'
import { InspectionProvider, useCtx, type Draft } from './ctx'
import { FindingSheet } from './finding-sheet'
import { Icon } from '@/components/icons'
import { ReviewScreen } from './review-screen'
import { RoomLinks, RoomListScreen } from './room-list'
import { parseRoute, useHash } from './route'
import { ConflictNotice, SaveIndicator } from './save-state'
import { ScopeScreen } from './scope-screen'
import { PropertyScreen, Setup } from './setup'

/** The whole on-site screen. Knows nothing about storage or the network: it is given the result of the hook. */
export function InspectionView({ state, actions, error }: ReturnType<UseInspection>) {
  if (error) return <div className="mx-auto max-w-xl p-4"><Notice tone="error">{error}</Notice><a href="/engineer" className="mt-3 inline-flex min-h-12 items-center font-semibold text-navy underline">Към моите огледи</a></div>
  if (!state) return <p role="status" className="p-6 text-center">Зарежда се…</p>
  return <InspectionProvider state={state} actions={actions}><Shell /></InspectionProvider>
}

function Shell() {
  const { state, input, photoCounts, failure, dismissFailure, finding, toast, drafts, go } = useCtx()
  const hash = useHash()
  const route = parseRoute(hash)
  const scopes = useMemo(() => visibleScopes(input), [input])
  const open = useMemo(() => missing(input, photoCounts), [input, photoCounts])
  const done = useMemo(() => progress(input, photoCounts), [input, photoCounts])
  const badDrafts = useMemo(() => {
    const units = new Map<string, InputUnit>()
    for (const s of scopes) for (const g of s.groups) for (const i of g.items) {
      units.set(`${s.scope}|${i.key}`, i.type === 'count' ? 'count' : numberUnit(i))
      for (const f of i.fields ?? []) units.set(`${s.scope}|${i.key}|${f.key}`, f.type === 'count' ? 'count' : numberUnit(f))
    }
    return Object.entries(drafts).filter(([id, d]: [string, Draft]) => {
      const [scope, key, entry, field] = id.split('|')
      const unit = units.get(field && units.has(`${scope}|${key}|${field}`) ? `${scope}|${key}|${field}` : `${scope}|${key}`)
      return unit !== undefined && entry !== undefined && !parseInput(d.text, unit).ok
    })
  }, [drafts, scopes])
  const at = route.screen === 'scope' ? scopes.findIndex((s) => s.scope === route.scope) : -1
  const current = scopes[at]
  const inside = state.setupConfirmed && route.screen !== 'list'

  useEffect(() => { if (!current) window.scrollTo({ top: 0, behavior: 'instant' }) }, [hash, current])

  return (
    <div className="min-h-dvh bg-warm">
      <header className="sticky top-0 z-30 bg-navy text-white">
        <div className="mx-auto flex max-w-[1400px] items-center gap-1 px-1 sm:px-3">
          {inside
            ? <button type="button" onClick={() => go('')} aria-label="Към помещенията" className="grid size-12 shrink-0 place-items-center"><Icon name="back" /></button>
            : <a href="/engineer" aria-label="Към моите огледи" className="grid size-12 shrink-0 place-items-center"><Icon name="back" /></a>}
          <p className="min-w-0 flex-1 truncate font-semibold">{current?.title ?? state.address}</p>
          <SaveIndicator />
        </div>
      </header>
      <div className="sticky top-12 z-20"><ConflictNotice /></div>
      {failure && <div className="sticky top-12 z-20"><Notice tone="error">{failure} <button type="button" onClick={dismissFailure} className="min-h-12 px-2 font-semibold underline">Разбрах</button></Notice></div>}
      <main id="main">
        {!state.setupConfirmed ? <Setup />
          : current ? (
            <div className="mx-auto max-w-[1400px] md:grid md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[21rem_minmax(0,1fr)]">
              <nav aria-label="Помещения" className="sticky top-12 hidden h-[calc(100dvh-7rem)] overflow-y-auto p-4 md:block"><RoomLinks scopes={scopes} progress={done} current={current.scope} /></nav>
              <ScopeScreen key={current.scope} scope={current} next={scopes[at + 1] ?? null} question={route.screen === 'scope' ? route.question : null} open={open.filter((m) => m.scope === current.scope)} />
            </div>
          )
          : route.screen === 'review' ? <ReviewScreen scopes={scopes} open={open} badDrafts={badDrafts} />
          : route.screen === 'property' ? <PropertyScreen />
          : <RoomListScreen scopes={scopes} progress={done} />}
      </main>
      {finding && <FindingSheet seed={finding} />}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">{toast && <p className="rounded-md bg-navy px-4 py-3 text-white shadow-lg">{toast}</p>}</div>
    </div>
  )
}
