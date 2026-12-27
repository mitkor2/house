'use client'
import { useId, useState, type ReactNode } from 'react'
import { Badge, Button, buttonClass, cx, inputClass, SeverityBadge } from '@/components/ui'
import { NOT_CHECKED_LABEL } from '@/domain/labels'
import { isOptional } from '@/domain/checklist/completeness'
import { formatAnswer } from '@/domain/checklist/format'
import type { InputUnit } from '@/domain/checklist/number-input'
import { numberUnit, type AnswerValue, type Dims, type Item, type NotCheckedReason } from '@/domain/checklist/types'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { NumberInput, Options, Stepper } from './inputs'
import { AddPhotos, PhotoStrip, QuickPhoto } from './photos'
import { Repeater } from './repeater'
import { Sheet } from './sheet'

export type SetValue = (fn: (prev: AnswerValue | null) => AnswerValue | null) => void

/** Why there is no answer. "Не е проверено" always needs a reason; it goes to the report. */
export function NoAnswerSheet({ label, onlyNotChecked, onPick, onClose }: { label: string; onlyNotChecked?: boolean; onPick: (v: AnswerValue) => void; onClose: () => void }) {
  const [other, setOther] = useState(false)
  const [detail, setDetail] = useState('')
  const id = useId()
  return (
    <Sheet title={onlyNotChecked ? 'Защо не е проверено?' : 'Без отговор'} onClose={onClose}>
      <p className="text-sm">{label}</p>
      {!onlyNotChecked && <Button variant="secondary" className="w-full" onClick={() => onPick({ t: 'na' })}>Неприложимо, няма такова</Button>}
      {!onlyNotChecked && <p className="font-semibold text-navy">Не е проверено, защото:</p>}
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(NOT_CHECKED_LABEL) as NotCheckedReason[]).map((r) => (
          <Button key={r} variant={r === 'other' && other ? 'primary' : 'secondary'} className="!px-2" onClick={() => (r === 'other' ? setOther(true) : onPick({ t: 'not_checked', reason: r }))}>{NOT_CHECKED_LABEL[r]}</Button>
        ))}
      </div>
      {other && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (detail.trim()) onPick({ t: 'not_checked', reason: 'other', detail: detail.trim() }) }}>
          <label htmlFor={id} className="block font-semibold text-navy">Причина (влиза в доклада)</label>
          <input id={id} autoFocus value={detail} maxLength={500} onChange={(e) => setDetail(e.target.value)} className={inputClass} />
          <Button type="submit" disabled={!detail.trim()} className="w-full">Запиши</Button>
        </form>
      )}
    </Sheet>
  )
}

const SEV_ON = { red: 'border-sev-red bg-sev-red text-white', yellow: 'border-sev-yellow bg-sev-yellow text-navy' }

export function CheckButtons({ item, value, set, labelledBy, disabled }: { item: Item; value: AnswerValue | null; set: SetValue; labelledBy: string; disabled?: boolean }) {
  const [asking, setAsking] = useState(false)
  const selected = value?.t === 'check' ? value.v : value?.t === 'na' || value?.t === 'not_checked' ? value.t : null
  type V = 'yes' | 'no' | 'na' | 'not_checked' | 'extra'
  const options: { value: V; label: string; tone?: string }[] = [
    { value: 'yes', label: 'Да', tone: 'border-sev-green bg-sev-green text-white' },
    { value: 'no', label: 'Не', tone: item.onNo === 'finding' ? SEV_ON[item.severity ?? 'yellow'] : undefined },
    { value: 'na', label: 'Неприложимо' },
    { value: 'not_checked', label: 'Не е проверено' },
  ]
  const pick = (v: V) => (v === 'not_checked' ? setAsking(true) : set(() => (v === 'na' ? { t: 'na' } : { t: 'check', v })))
  return (
    <>
      <Options<V> labelledBy={labelledBy} options={options} selected={selected ? [selected as V] : []} onPick={pick} columns="grid-cols-2 lg:grid-cols-4" disabled={disabled} />
      {item.extraAnswer && <div className="mt-2"><Options<V> labelledBy={labelledBy} columns="grid-cols-1" options={[{ value: 'extra', label: item.extraAnswer }]} selected={selected === 'extra' ? ['extra'] : []} onPick={pick} disabled={disabled} /></div>}
      {asking && <NoAnswerSheet label={item.label} onlyNotChecked onClose={() => setAsking(false)} onPick={(v) => { set(() => v); setAsking(false) }} />}
    </>
  )
}

/** "По проект" stays folded without a drawing: with no design value nothing is compared. */
function ProjectPair({ item, hasProject, fact, project }: { item: Item; hasProject: boolean; fact: ReactNode; project: ReactNode }) {
  const { state } = useCtx()
  const [open, setOpen] = useState(false)
  if (!item.withProject) return fact
  if (!open && !hasProject && !state.context.hasPlan) {
    return (
      <div className="space-y-1">
        {fact}
        <button type="button" onClick={() => setOpen(true)} className={buttonClass('quiet', '!justify-start !px-0')}><Icon name="plus" className="size-4" />Стойност по проект</button>
      </div>
    )
  }
  return <div className="grid gap-3 sm:grid-cols-2">{fact}<div className="rounded-md bg-warm p-2">{project}</div></div>
}

const DIMS: { key: keyof Dims; label: string }[] = [{ key: 'length', label: 'Дължина' }, { key: 'width', label: 'Ширина' }, { key: 'height', label: 'Височина' }]
const emptyDims = (d: Dims | undefined) => !d || Object.values(d).every((v) => v === null || v === undefined)

/** The control for one value: used by questions and by repeater fields. */
export function ValueInput({ item, value, set, draftId, name, labelledBy, scope, entryId }: {
  item: Item; value: AnswerValue | null; set: SetValue; draftId: string; name: string; labelledBy: string; scope: string; entryId?: string
}) {
  const { state, readOnly, photos } = useCtx()
  const unit: InputUnit = item.type === 'count' ? 'count' : numberUnit(item)

  switch (item.type) {
    case 'check':
      return <CheckButtons item={item} value={value} set={set} labelledBy={labelledBy} disabled={readOnly} />
    case 'count': {
      const v = value?.t === 'count' ? value : null
      const put = (patch: { fact?: number | null; project?: number | null; split?: Record<string, number> }) => set((prev) => {
        const next = { ...(prev?.t === 'count' ? prev : { t: 'count' as const, fact: null }), ...patch }
        return next.fact === null && (next.project ?? null) === null && !next.split ? null : next
      })
      const putSplit = (part: string, n: number | null) => set((prev) => {
        const old = prev?.t === 'count' ? prev : { t: 'count' as const, fact: null }
        const split = { ...old.split }
        if (n === null) delete split[part]
        else split[part] = n
        const parts = Object.values(split)
        const next = { t: 'count' as const, fact: parts.length ? parts.reduce((a, b) => a + b, 0) : null, project: old.project ?? null, ...(parts.length ? { split } : {}) }
        return next.fact === null && next.project === null ? null : next
      })
      const label = item.withProject ? 'Факт' : 'Брой'
      const fact = item.split ? (
        <div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {item.split.map((part) => <Stepper key={part} id={`${draftId}|${part}`} label={part[0]!.toUpperCase() + part.slice(1)} name={`${name}, ${part}`} value={v?.split?.[part]} onChange={(n) => putSplit(part, n)} disabled={readOnly} />)}
          </div>
          {v && v.fact !== null && <p className="mt-2 font-semibold text-navy">Общо: {v.fact} бр.</p>}
        </div>
      ) : <Stepper id={`${draftId}|fact`} label={label} name={name} value={v?.fact} onChange={(fact) => put({ fact })} disabled={readOnly} hideLabel={!item.withProject} />
      return <ProjectPair item={item} hasProject={(v?.project ?? null) !== null} fact={fact} project={<Stepper id={`${draftId}|project`} label="По проект" name={`${name}, по проект`} value={v?.project} onChange={(project) => put({ project })} disabled={readOnly} />} />
    }
    case 'number': {
      const v = value?.t === 'number' ? value : null
      const put = (patch: { fact?: number | null; project?: number | null }) => set((prev) => {
        const next = { ...(prev?.t === 'number' ? prev : { t: 'number' as const, fact: null }), ...patch }
        return next.fact === null && (next.project ?? null) === null ? null : next
      })
      const isArea = unit === 'm2'
      return (
        <ProjectPair
          item={item} hasProject={isArea || (v?.project ?? null) !== null}
          fact={<NumberInput id={`${draftId}|fact`} label={item.withProject ? (isArea ? 'Факт (измерена)' : 'Факт') : item.label} hideLabel={!item.withProject} name={name} value={v?.fact} unit={unit} onChange={(fact) => put({ fact })} disabled={readOnly} />}
          project={<NumberInput id={`${draftId}|project`} label={isArea ? 'По проект или документ' : 'По проект'} name={`${name}, по проект`} value={v?.project} unit={unit} onChange={(project) => put({ project })} disabled={readOnly} />}
        />
      )
    }
    case 'dimensions': case 'dimensions2': {
      const v = value?.t === 'dimensions' ? value : null
      const parts = item.type === 'dimensions2' ? DIMS.slice(1) : DIMS
      const put = (side: 'fact' | 'project', key: keyof Dims, n: number | null) => set((prev) => {
        const old = prev?.t === 'dimensions' ? prev : { t: 'dimensions' as const, fact: {} }
        const next = { ...old, [side]: { ...old[side], [key]: n } }
        if (emptyDims(next.project)) delete next.project
        return emptyDims(next.fact) && !next.project ? null : next
      })
      const row = (side: 'fact' | 'project') => (
        <div className="space-y-1">
          {item.withProject && <p className="text-sm font-semibold text-navy">{side === 'fact' ? 'Факт' : 'По проект'}</p>}
          <div className="flex gap-2">
            {parts.map((d) => <NumberInput key={d.key} id={`${draftId}|${side}.${d.key}`} label={d.label} name={`${name}: ${d.label.toLowerCase()}${side === 'project' ? ', по проект' : ''}`} value={v?.[side]?.[d.key]} unit="m" onChange={(n) => put(side, d.key, n)} disabled={readOnly} />)}
          </div>
        </div>
      )
      return <ProjectPair item={item} hasProject={!emptyDims(v?.project)} fact={row('fact')} project={row('project')} />
    }
    case 'choice': case 'condition': case 'room_ref': {
      const options = item.type === 'room_ref' ? state.rooms.map((r) => ({ value: r.id, label: r.name })) : (item.options ?? (item.type === 'condition' ? state.checklist.conditionScale : [])).map((o) => ({ value: o, label: o }))
      return <Options labelledBy={labelledBy} options={options} selected={value?.t === 'choice' ? [value.v] : []} onPick={(v) => set((prev) => (prev?.t === 'choice' && prev.v === v ? null : { t: 'choice', v }))} columns={options.length > 6 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'} disabled={readOnly} />
    }
    case 'multi':
      return (
        <Options
          labelledBy={labelledBy} options={(item.options ?? []).map((o) => ({ value: o, label: o }))} selected={value?.t === 'multi' ? value.v : []} disabled={readOnly}
          columns={(item.options ?? []).every((o) => o.length <= 3) ? 'grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}
          onPick={(o) => set((prev) => {
            const old = prev?.t === 'multi' ? prev.v : []
            // Keeps the order of the checklist, and "Няма ..." excludes the rest.
            const none = (x: string) => x.startsWith('Няма')
            const picked = old.includes(o) ? old.filter((x) => x !== o) : [...old.filter((x) => none(x) === none(o)), o]
            return picked.length ? { t: 'multi', v: (item.options ?? []).filter((x) => picked.includes(x)) } : null
          })}
        />
      )
    case 'yesno':
      return <Options labelledBy={labelledBy} options={[{ value: 'yes', label: 'Да' }, { value: 'no', label: 'Не' }]} selected={value?.t === 'yesno' ? [value.v ? 'yes' : 'no'] : []} onPick={(v) => set(() => ({ t: 'yesno', v: v === 'yes' }))} disabled={readOnly} />
    case 'text':
      return <TextArea value={value?.t === 'text' ? value.v : ''} labelledBy={labelledBy} disabled={readOnly} onChange={(v) => set(() => (v.trim() ? { t: 'text', v } : null))} />
    case 'photo': {
      const mine = photos(scope, undefined, entryId).filter((p) => value?.t === 'photo' && p.id === value.photoId)
      return <div className="space-y-2"><PhotoStrip photos={mine} /><AddPhotos compact target={{ scope, questionKey: draftId.split('|')[1], entryId }} onAdded={(p) => { if (p[0]) set(() => ({ t: 'photo', photoId: p[0]!.id })) }} /></div>
    }
    default:
      return null
  }
}

function TextArea({ value, onChange, labelledBy, disabled }: { value: string; onChange: (v: string) => void; labelledBy: string; disabled?: boolean }) {
  // Local while focused, so a slow device never moves the cursor.
  const [text, setText] = useState<string | null>(null)
  return (
    <textarea
      rows={2} maxLength={4000} aria-labelledby={labelledBy} disabled={disabled} value={text ?? value}
      onFocus={() => setText(value)} onBlur={() => setText(null)}
      onChange={(e) => { setText(e.target.value); onChange(e.target.value) }}
      className={cx(inputClass, 'field-sizing-content min-h-20 disabled:bg-warm-2')}
    />
  )
}

function NoteField({ scope, item, note, onClose }: { scope: string; item: Item; note: string; onClose: () => void }) {
  const { actions, run, readOnly, openFinding, photos } = useCtx()
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? note
  return (
    <div className="space-y-2 rounded-md bg-warm p-3">
      <div className="flex items-center justify-between gap-2"><span id={id} className="font-semibold text-navy">Бележка</span><Badge>вътрешно</Badge></div>
      <textarea
        rows={2} autoFocus={!note} maxLength={4000} aria-labelledby={id} disabled={readOnly} value={shown} className={cx(inputClass, 'field-sizing-content min-h-20')}
        onFocus={() => setText(note)}
        onBlur={() => { setText(null); if (!shown.trim()) onClose() }}
        onChange={(e) => { setText(e.target.value); void run(actions.setNote(scope, item.key, e.target.value)) }}
      />
      {!readOnly && shown.trim() && <ToFinding onClick={() => openFinding({ scope, questionKey: item.key, title: '', observed: shown.trim(), severity: item.severity ?? 'yellow', photoIds: photos(scope, item.key).map((p) => p.id) })} />}
    </div>
  )
}
const ToFinding = ({ onClick }: { onClick: () => void }) => <Button variant="secondary" className="w-full sm:w-auto" onClick={onClick}><Icon name="flag" />Направи констатация</Button>

export function Question({ scope, item }: { scope: string; item: Item }) {
  const { state, answer, update, photos, readOnly, openFinding, clearDrafts } = useCtx()
  const id = useId()
  const [noteOpen, setNoteOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const record = answer(scope, item.key)
  const value = record?.value ?? null
  const note = record?.note ?? state.looseNotes.find((n) => n.scope === scope && n.questionKey === item.key)?.note ?? ''
  const draftId = `${scope}|${item.key}`
  const set: SetValue = (fn) => update(scope, item.key, fn)
  const isPhotos = item.type === 'photos'
  const own = item.type === 'repeater' ? photos(scope, item.key, null) : photos(scope, item.key)
  const roomPhotos = isPhotos ? photos(scope).length : 0
  const saysNo = value?.t === 'check' && value.v === 'no'
  const internalText = item.type === 'text' && item.internal && value?.t === 'text' ? value.v.trim() : ''
  const action = 'flex min-h-12 items-center gap-1 rounded-md px-1.5 text-sm font-semibold text-navy hover:bg-warm'

  return (
    <article id={`q-${item.key}`} tabIndex={-1} aria-labelledby={id} className="scroll-mt-32 space-y-3 rounded-card border border-line bg-white shadow-card p-4 focus:outline-none">
      <div className="flex items-start justify-between gap-3">
        <h3 id={id} className="text-base leading-snug">{item.label}</h3>
        {item.internal && <Badge>вътрешно</Badge>}
      </div>
      {item.note && item.type !== 'auto' && (
        <details className="-my-2 text-sm"><summary className="min-h-12 py-3.5 text-sand-dark">Пояснение</summary>{item.note}</details>
      )}
      {(value?.t === 'not_checked' || (value?.t === 'repeater' && !value.entries.length)) && (
        <p className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-sand bg-warm px-3 py-1 text-navy">
          {value.t === 'repeater' && item.key === 'window' ? 'Няма прозорец' : formatAnswer(item, value)}
          {!readOnly && <button type="button" className={action} onClick={() => set(() => null)}>Изчисти</button>}
        </p>
      )}
      {isPhotos ? (
        <p className={cx('text-sm', roomPhotos >= (item.min ?? 0) ? 'text-sev-green font-semibold' : '')}>Снимки в помещението: {roomPhotos}{item.min ? ` от поне ${item.min}` : ''}</p>
      ) : item.type === 'repeater'
        ? <Repeater scope={scope} item={item} value={value} set={set} />
        : <ValueInput item={item} value={value} set={set} draftId={draftId} name={item.label} labelledBy={id} scope={scope} />}

      {saysNo && item.onNo === 'finding' && <p className="flex flex-wrap items-center gap-2 text-sm">Предложение за констатация: <SeverityBadge severity={item.severity ?? 'yellow'} />{!own.length && 'Добавете снимка.'}</p>}
      {saysNo && item.onNo === 'info' && <p className="text-sm">Отбелязва се като липса, не като дефект.</p>}
      {internalText && !readOnly && <ToFinding onClick={() => openFinding({ scope, questionKey: item.key, title: '', observed: internalText, severity: 'yellow', photoIds: [] })} />}

      <PhotoStrip photos={own} />
      {isPhotos ? <AddPhotos target={{ scope, questionKey: item.key }} /> : (
        <>
          {(noteOpen || note) && <NoteField scope={scope} item={item} note={note} onClose={() => setNoteOpen(false)} />}
          {!readOnly && (
            <div className="-mx-2 -mb-2 flex flex-wrap items-center">
              <QuickPhoto target={{ scope, questionKey: item.key }} className={action} label={item.label} />
              {!note && !noteOpen && item.type !== 'text' && <button type="button" className={action} onClick={() => setNoteOpen(true)} aria-label={`Бележка: ${item.label}`}><Icon name="note" />Бележка</button>}
              {item.type === 'repeater' && !value && !isOptional(item) && <button type="button" className={cx(action, 'ml-auto')} onClick={() => set(() => ({ t: 'repeater', entries: [] }))} aria-label={`${item.key === 'window' ? 'Няма прозорец' : 'Няма такива'}: ${item.label}`}><Icon name="close" />{item.key === 'window' ? 'Няма прозорец' : 'Няма такива'}</button>}
              {item.type !== 'check' && value?.t !== 'repeater' && !isOptional(item) && <button type="button" className={cx(action, item.type !== 'repeater' && 'ml-auto')} onClick={() => setAsking(true)} aria-label={`Без отговор: ${item.label}`}>Без отговор</button>}
            </div>
          )}
        </>
      )}
      {asking && <NoAnswerSheet label={item.label} onClose={() => setAsking(false)} onPick={(v) => { clearDrafts(`${draftId}|`); set(() => v); setAsking(false) }} />}
    </article>
  )
}
