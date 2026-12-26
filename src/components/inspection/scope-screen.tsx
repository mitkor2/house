'use client'
import { useEffect, useId, useState } from 'react'
import { Button, inputClass, Notice } from '@/components/ui'
import type { MissingItem } from '@/domain/checklist/completeness'
import type { Item } from '@/domain/checklist/types'
import type { VisibleScope } from '@/domain/checklist/visibility'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { Question } from './question'
import { BottomBar } from './room-list'
import { scopeHash } from './route'
import { Sheet } from './sheet'

/** All questions of one room. Rows marked "Неприложимо" leave the list and can be brought back. */
export function ScopeScreen({ scope, next, question, open }: { scope: VisibleScope; next: VisibleScope | null; question: string | null; open: MissingItem[] }) {
  const { answer, go, openFinding, readOnly } = useCtx()
  const [cursor, setCursor] = useState<string | null>(null)
  const isNa = (i: Item) => answer(scope.scope, i.key)?.value?.t === 'na'
  useEffect(() => {
    if (!question) { window.scrollTo({ top: 0, behavior: 'instant' }); return }
    const el = document.getElementById(`q-${question}`)
    el?.scrollIntoView({ block: 'start', behavior: 'instant' })
    el?.focus({ preventScroll: true })
  }, [question, scope.scope])
  /** Next unanswered question after the last one visited, then from the top. */
  function jump() {
    const keys = [...new Set(open.map((m) => m.questionKey))]
    const key = keys[(cursor ? keys.indexOf(cursor) + 1 : 0) % keys.length]
    if (!key) return
    setCursor(key)
    const el = document.getElementById(`q-${key}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el?.focus({ preventScroll: true })
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-3 pb-28 sm:p-4 sm:pb-28">
      <div className="flex items-start justify-between gap-2 px-1">
        <h1 className="min-w-0 text-2xl [overflow-wrap:anywhere]">{scope.title}</h1>
        {scope.room && !readOnly && <RoomMenu key={scope.scope} scope={scope} />}
      </div>
      {scope.groups.map((g) => {
        const shown = g.items.filter((i) => !isNa(i))
        const hidden = g.items.filter(isNa)
        return (
          <section key={g.key} aria-label={g.title} className="space-y-3">
            <h2 className="px-1 text-lg">{g.title}</h2>
            {shown.map((i) => <Question key={i.key} scope={scope.scope} item={i} />)}
            {hidden.length > 0 && <HiddenItems scope={scope.scope} items={hidden} />}
          </section>
        )
      })}
      {!scope.groups.length && <Notice>Няма въпроси за това помещение.</Notice>}
      {!readOnly && <Button variant="secondary" className="w-full" onClick={() => openFinding({ scope: scope.scope, title: '', observed: '', severity: 'yellow', photoIds: [] })}><Icon name="flag" />Добави констатация</Button>}
      <BottomBar>
        <div className="mx-auto grid w-full max-w-3xl grid-cols-3 gap-2">
          <Button variant="secondary" className="!px-1 text-sm" onClick={() => go('')}>Помещения</Button>
          <Button variant="secondary" className="!px-1 text-sm" disabled={!open.length} onClick={jump}>{open.length ? `Празни (${new Set(open.map((m) => m.questionKey)).size})` : 'Попълнено'}</Button>
          <Button className="!px-1 text-sm" onClick={() => go(next ? scopeHash(next.scope) : 'review')}>{next ? 'Следващо' : 'Преглед'}<Icon name="next" className="size-4" /></Button>
        </div>
      </BottomBar>
    </div>
  )
}

function HiddenItems({ scope, items }: { scope: string; items: Item[] }) {
  const { update, readOnly } = useCtx()
  return (
    <details className="rounded-card border border-dashed border-control px-4">
      <summary className="min-h-12 py-3 text-sm font-semibold text-navy">Неприложими ({items.length})</summary>
      <ul className="divide-y divide-line pb-2">
        {items.map((i) => (
          <li key={i.key} id={`q-${i.key}`} tabIndex={-1} className="flex items-center justify-between gap-3 text-sm">
            <span>{i.label}</span>
            {!readOnly && <button type="button" className="min-h-12 px-3 font-semibold text-navy underline underline-offset-4" aria-label={`Върни: ${i.label}`} onClick={() => update(scope, i.key, () => null)}>Върни</button>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function RoomMenu({ scope }: { scope: VisibleScope }) {
  const { state, actions, run, go, photos } = useCtx()
  const room = scope.room!
  const id = useId()
  const [open, setOpen] = useState<'edit' | 'remove' | null>(null)
  const [name, setName] = useState(room.name)
  const answers = state.answers.filter((a) => a.scope === room.id && (a.value || a.note)).length + state.looseNotes.filter((n) => n.scope === room.id).length
  const pictures = photos(room.id).length
  const remove = async () => {
    setOpen(null)
    if ((await run(actions.removeRoom(room.id).then(() => true)))) go('')
  }
  return (
    <>
      <button type="button" onClick={() => { setName(room.name); setOpen('edit') }} aria-label="Преименувай или махни помещението" className="grid size-12 shrink-0 place-items-center rounded-md text-navy hover:bg-warm-2"><Icon name="edit" /></button>
      {open === 'edit' && (
        <Sheet title="Помещение" onClose={() => setOpen(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void run(actions.renameRoom(room.id, name.trim())); setOpen(null) }}>
            <label htmlFor={id} className="block font-semibold text-navy">Име</label>
            <input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={inputClass} />
            <Button type="submit" className="w-full" disabled={!name.trim()}>Запиши името</Button>
          </form>
          <Button variant="quiet" className="w-full !text-sev-red" onClick={() => (answers || pictures ? setOpen('remove') : void remove())}><Icon name="trash" />Махни помещението</Button>
        </Sheet>
      )}
      {open === 'remove' && (
        <Sheet title={`Да махнем ли „${room.name}“?`} onClose={() => setOpen(null)} footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => setOpen(null)}>Отказ</Button><Button variant="danger" className="flex-1" onClick={() => void remove()}>Махни</Button></div>}>
          <p>Помещението е попълнено: {answers} {answers === 1 ? 'отговор' : 'отговора'} и {pictures} {pictures === 1 ? 'снимка' : 'снимки'}. Те няма да влязат в доклада.</p>
        </Sheet>
      )}
    </>
  )
}
