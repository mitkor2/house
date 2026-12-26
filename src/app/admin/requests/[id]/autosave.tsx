'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { cx, Field, inputClass } from '@/components/ui'
import type { ActionResult } from '@/server/errors'
import { OFFLINE } from './call-panel'

export type Save<V> = (value: V) => Promise<ActionResult<void>>

/**
 * One field that saves itself. A value changed by a colleague shows up after a refresh unless this person is
 * in the middle of editing the same field.
 */
export function useAutosave<V>(initial: V, save: Save<V>) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [stored, setStored] = useState(initial)
  const [server, setServer] = useState(initial)
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; text: string }>({ kind: 'idle' })
  const running = useRef(false)
  /** Typed or tapped while an earlier value was still on its way. */
  const queued = useRef<{ value: V } | null>(null)
  if (initial !== server) {
    setServer(initial)
    if (value === stored) setValue(initial)
    setStored(initial)
  }
  async function commit(next: V = value) {
    if (running.current) {
      queued.current = { value: next }
      return
    }
    if (next === stored) return
    running.current = true
    for (let job: { value: V } | null = { value: next }; job; ) {
      const sent: V = job.value
      queued.current = null
      setState({ kind: 'saving' })
      try {
        const r = await save(sent)
        if (r.ok) {
          setStored(sent)
          setState({ kind: 'saved' })
        } else setState({ kind: 'error', text: Object.values(r.fields ?? {})[0] ?? r.error })
      } catch {
        setState({ kind: 'error', text: OFFLINE })
      }
      const waiting = queued.current as { value: V } | null
      job = waiting && waiting.value !== sent ? waiting : null
    }
    running.current = false
    router.refresh()
  }
  // The phone switches to the dialler while a field is still focused.
  const latest = useRef(commit)
  useEffect(() => { latest.current = commit })
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void latest.current() }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])
  return { value, setValue, commit, state, dirty: value !== stored }
}

export function SaveMark({ state, dirty }: { state: ReturnType<typeof useAutosave>['state']; dirty: boolean }) {
  const t = state.kind === 'saving' ? 'Записване…' : dirty ? 'Не е записано' : state.kind === 'saved' ? 'Записано' : ''
  return <span role="status" className="text-sm font-normal text-sand-dark">{t}</span>
}

export function TextField({ id, label, hint, initial, save, area, disabled, ...input }: {
  id: string; label: string; hint?: string; initial: string; save: Save<string>; area?: boolean; disabled?: boolean
} & Pick<React.ComponentProps<'input'>, 'inputMode' | 'type' | 'maxLength' | 'autoComplete'>) {
  const f = useAutosave(initial, save)
  const error = f.state.kind === 'error' ? f.state.text : undefined
  const common = {
    id, value: f.value, disabled, 'aria-describedby': `${id}-d`, 'aria-invalid': error ? true : undefined, className: inputClass,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => f.setValue(e.target.value), onBlur: () => void f.commit(),
  }
  return (
    <div className="relative">
      <Field id={id} label={label} hint={hint} error={error}>
        {area
          ? <textarea rows={4} {...common} maxLength={input.maxLength} />
          : <input autoComplete="off" {...input} {...common} onKeyDown={(e) => { if (e.key === 'Enter') void f.commit() }} />}
      </Field>
      <span className="absolute right-0 top-0.5"><SaveMark state={f.state} dirty={f.dirty} /></span>
    </div>
  )
}

/** Buttons instead of a select: one tap, saved at once. Tapping the chosen answer clears it. */
export function ChoiceField<V extends string | boolean>({ label, options, initial, save, required, disabled }: {
  label: string; options: readonly (readonly [V, string])[]; initial: V | null; save: Save<V | null>; required?: boolean; disabled?: boolean
}) {
  const f = useAutosave<V | null>(initial, save)
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="float-left font-semibold text-navy">{label}</legend>
      <span className="float-right"><SaveMark state={f.state} dirty={f.dirty} /></span>
      <div className="clear-both flex flex-wrap gap-2 pt-1.5">
        {options.map(([v, text]) => (
          <button
            key={String(v)} type="button" aria-pressed={f.value === v}
            onClick={() => { const next = f.value === v && !required ? null : v; f.setValue(next); void f.commit(next) }}
            className={cx('min-h-12 min-w-16 grow rounded-md border px-3 font-semibold sm:grow-0', f.value === v ? 'border-navy bg-navy text-white' : 'border-[#8a93a0] bg-white text-navy', 'disabled:opacity-60')}
          >{text}</button>
        ))}
      </div>
      {f.state.kind === 'error' && <p role="alert" className="text-sm font-semibold text-sev-red">{f.state.text}</p>}
    </fieldset>
  )
}
