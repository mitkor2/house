'use client'
import { useId, useState } from 'react'
import { Button, cx } from '@/components/ui'
import { missingFields } from '@/domain/checklist/completeness'
import { formatAnswer } from '@/domain/checklist/format'
import type { AnswerValue, Item } from '@/domain/checklist/types'
import { visibleFields } from '@/domain/checklist/visibility'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { PhotoStrip, QuickPhoto } from './photos'
import { NoAnswerSheet, ValueInput, type SetValue } from './question'
import { Sheet } from './sheet'

type Entry = Extract<AnswerValue, { t: 'repeater' }>['entries'][number]
const entriesOf = (v: AnswerValue | null): Entry[] => (v?.t === 'repeater' ? v.entries : [])
const wrap = (entries: Entry[]): AnswerValue | null => (entries.length ? { t: 'repeater', entries } : null)

/** Windows, doors, furniture, readings: as many entries as there are. */
export function Repeater({ scope, item, value, set }: { scope: string; item: Item; value: AnswerValue | null; set: SetValue }) {
  const { readOnly, photos, actions, run, clearDrafts } = useCtx()
  const [openId, setOpenId] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const entries = entriesOf(value)
  const add = (fields: Entry['fields'] = {}) => {
    const id = crypto.randomUUID()
    set((prev) => wrap([...entriesOf(prev), { id, fields }]))
    setOpenId(id)
  }
  const remove = (id: string) => {
    set((prev) => wrap(entriesOf(prev).filter((e) => e.id !== id)))
    clearDrafts(`${scope}|${item.key}|${id}|`)
    for (const p of photos(scope, item.key, id)) void run(actions.removePhoto(p.id))
    setRemoving(null)
  }
  return (
    <div className="space-y-2">
      {entries.map((e, i) => (
        <EntryCard
          key={e.id} scope={scope} item={item} entry={e} n={i + 1} open={openId === e.id} onToggle={() => setOpenId(openId === e.id ? null : e.id)}
          setField={(key, fn) => set((prev) => wrap(entriesOf(prev).map((x) => {
            if (x.id !== e.id) return x
            const { [key]: old, ...rest } = x.fields
            const next = fn(old ?? null)
            return { ...x, fields: next ? { ...rest, [key]: next } : rest }
          })))}
          onRemove={() => (Object.keys(e.fields).length || photos(scope, item.key, e.id).length ? setRemoving(e.id) : remove(e.id))}
          // A copy keeps the sizes and kinds; its photo and remarks belong to the first one only.
          onCopy={() => add(Object.fromEntries(Object.entries(e.fields).filter(([, v]) => v.t !== 'photo' && v.t !== 'text' && v.t !== 'check' && v.t !== 'not_checked')))}
        />
      ))}
      {!readOnly && <Button variant="secondary" className="w-full" onClick={() => add()}><Icon name="plus" />Добави: {item.label.toLowerCase()}</Button>}
      {removing && (
        <Sheet
          title="Премахване" onClose={() => setRemoving(null)}
          footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => setRemoving(null)}>Отказ</Button><Button variant="danger" className="flex-1" onClick={() => remove(removing)}>Премахни</Button></div>}
        >
          <p>„{item.label} {entries.findIndex((e) => e.id === removing) + 1}“ има попълнени данни. Те и снимките към записа ще се изтрият.</p>
        </Sheet>
      )}
    </div>
  )
}

function EntryCard({ scope, item, entry, n, open, onToggle, setField, onRemove, onCopy }: {
  scope: string; item: Item; entry: Entry; n: number; open: boolean; onToggle: () => void
  setField: (key: string, fn: (prev: AnswerValue | null) => AnswerValue | null) => void; onRemove: () => void; onCopy: () => void
}) {
  const { input, readOnly, photos, state } = useCtx()
  const fields = visibleFields(item, entry.fields, input)
  const left = missingFields(item, entry.fields, input).length
  const summary = fields.filter((f) => entry.fields[f.key] && f.type !== 'text' && f.type !== 'photo').slice(0, 3).map((f) => formatAnswer(f, entry.fields[f.key], state.rooms)).join(', ')
  const own = photos(scope, item.key, entry.id)
  const action = 'flex min-h-12 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-navy hover:bg-warm-2'
  return (
    <section className="rounded-md border border-line bg-warm" aria-label={`${item.label} ${n}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-13 w-full items-center gap-3 px-3 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-navy">{n}. {summary || 'Нов запис'}</span>
          {left > 0 && item.affectsFindings !== false && <span className="block text-sm">Остават {left}</span>}
        </span>
        <Icon name="down" className={cx('size-5 text-navy transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-line p-3">
          {fields.map((f) => <Field key={f.key} scope={scope} item={item} entryId={entry.id} field={f} n={n} value={entry.fields[f.key] ?? null} set={(fn) => setField(f.key, fn)} />)}
          <PhotoStrip photos={own.filter((p) => !Object.values(entry.fields).some((v) => v.t === 'photo' && v.photoId === p.id))} />
          {!readOnly && (
            <div className="-mx-1 flex flex-wrap items-center">
              <QuickPhoto target={{ scope, questionKey: item.key, entryId: entry.id }} className={action} label={`${item.label} ${n}`} />
              <button type="button" className={action} onClick={onCopy}><Icon name="copy" />Още един такъв</button>
              <button type="button" className={cx(action, 'ml-auto text-sev-red')} onClick={onRemove} aria-label={`Премахни ${item.label} ${n}`}><Icon name="trash" />Премахни</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Field({ scope, item, entryId, field, n, value, set }: { scope: string; item: Item; entryId: string; field: Item; n: number; value: AnswerValue | null; set: SetValue }) {
  const { readOnly, clearDrafts } = useCtx()
  const id = useId()
  const [asking, setAsking] = useState(false)
  const draftId = `${scope}|${item.key}|${entryId}|${field.key}`
  const none = value?.t === 'na' || value?.t === 'not_checked'
  const skippable = !['check', 'text', 'photo', 'count', 'yesno'].includes(field.type)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p id={id} className="font-semibold text-navy">{field.label}</p>
        {skippable && !none && !value && !readOnly && <button type="button" onClick={() => setAsking(true)} aria-label={`Без отговор: ${field.label}`} className="-my-2 grid min-h-12 min-w-12 place-items-center text-navy"><Icon name="more" /></button>}
      </div>
      {none && field.type !== 'check' && (
        <p className="flex items-center justify-between gap-2 border-l-4 border-sand bg-white px-3 text-navy">{formatAnswer(field, value)}{!readOnly && <button type="button" className="min-h-12 px-2 text-sm font-semibold" onClick={() => set(() => null)}>Изчисти</button>}</p>
      )}
      {!(none && field.type !== 'check') && <ValueInput item={field} value={value} set={set} draftId={draftId} name={`${item.label} ${n}, ${field.label}`} labelledBy={id} scope={scope} entryId={entryId} />}
      {asking && <NoAnswerSheet label={field.label} onClose={() => setAsking(false)} onPick={(v) => { clearDrafts(`${draftId}|`); set(() => v); setAsking(false) }} />}
    </div>
  )
}
