'use client'
import { useId, type ReactNode } from 'react'
import { cx, inputClass } from '@/components/ui'
import { formatInput, parseInput, UNIT_LABEL, type InputUnit } from '@/domain/checklist/number-input'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'

/** Accepts comma and dot. Unreadable text stays on screen with an error until it is corrected. */
export function NumberInput({ id, label, name, value, unit, onChange, compact, hideLabel, disabled }: {
  /** Stable key: where the text is kept while it cannot be read. */
  id: string
  label: string
  /** Full name for the final check, e.g. "Ширина, по проект". */
  name: string
  value: number | null | undefined
  unit: InputUnit
  onChange: (v: number | null) => void
  compact?: boolean
  hideLabel?: boolean
  disabled?: boolean
}) {
  const { drafts, setDraft } = useCtx()
  const uid = useId()
  const draft = drafts[id]
  const text = draft?.text ?? formatInput(value, unit)
  const parsed = parseInput(text, unit)
  const message = parsed.ok ? parsed.warning : parsed.error
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={uid} className={compact || hideLabel ? 'sr-only' : 'mb-1 block text-sm'}>{label}</label>
      <div className="relative">
        <input
          id={uid} value={text} disabled={disabled} type="text" inputMode={unit === 'count' ? 'numeric' : 'decimal'} autoComplete="off" enterKeyHint="next"
          aria-invalid={!parsed.ok} aria-describedby={message ? `${uid}-m` : undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const t = e.target.value
            setDraft(id, { text: t, label: name })
            const p = parseInput(t, unit)
            if (p.ok) onChange(p.value)
          }}
          onBlur={() => { if (parsed.ok) setDraft(id, null) }}
          className={cx(inputClass, compact ? 'text-center text-lg font-semibold' : 'pr-12 text-lg', 'disabled:bg-warm-2')}
        />
        {!compact && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm">{UNIT_LABEL[unit]}</span>}
      </div>
      {message && <p id={`${uid}-m`} role="alert" className={cx('mt-1 text-sm font-semibold', parsed.ok ? 'text-sand-dark' : 'text-sev-red')}>{message}{!parsed.ok && ' Не е записано.'}</p>}
    </div>
  )
}

export function Stepper({ id, label, name, value, onChange, min = 0, disabled, hideLabel }: {
  id: string; label: string; name: string; value: number | null | undefined; onChange: (v: number | null) => void; min?: number; disabled?: boolean; hideLabel?: boolean
}) {
  const btn = 'grid size-12 shrink-0 place-items-center rounded-md border border-navy bg-white text-navy disabled:opacity-40'
  const n = value ?? null
  const { setDraft } = useCtx()
  const step = (v: number) => { setDraft(id, null); onChange(v) }
  return (
    <div className="min-w-0">
      {!hideLabel && <p aria-hidden className="mb-1 text-sm">{label}</p>}
      <div role="group" aria-label={label} className="flex max-w-60 items-start gap-1.5">
        <button type="button" className={btn} disabled={disabled || (n !== null && n <= min)} aria-label={`${label}: по-малко`} onClick={() => step(n === null ? min : n - 1)}><Icon name="minus" /></button>
        <NumberInput id={id} label={label} name={name} value={n} unit="count" compact disabled={disabled} onChange={onChange} />
        <button type="button" className={btn} disabled={disabled} aria-label={`${label}: повече`} onClick={() => step((n ?? min) + 1)}><Icon name="plus" /></button>
      </div>
    </div>
  )
}

/** Large toggle buttons for one or several choices. */
export function Options<T extends string>({ options, selected, onPick, labelledBy, columns = 'grid-cols-2', disabled }: {
  options: { value: T; label: ReactNode; tone?: string }[]; selected: T[]; onPick: (v: T) => void; labelledBy: string; columns?: string; disabled?: boolean
}) {
  return (
    <div role="group" aria-labelledby={labelledBy} className={cx('grid gap-2', columns)}>
      {options.map((o) => {
        const on = selected.includes(o.value)
        return (
          <button
            key={o.value} type="button" aria-pressed={on} disabled={disabled} onClick={() => onPick(o.value)}
            className={cx(
              'flex min-h-13 items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-center font-semibold leading-tight transition [overflow-wrap:anywhere] disabled:opacity-60',
              on ? (o.tone ?? 'border-navy bg-navy text-white') : 'border-control bg-white text-navy hover:bg-warm',
            )}
          >
            {on && <Icon name="check" className="size-4" />}{o.label}
          </button>
        )
      })}
    </div>
  )
}
