'use client'
import { createContext, useContext, useId, useState, useTransition, type ReactNode } from 'react'
import { Button, cx, Field, inputClass, Notice, type buttonClass } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import type { ActionResult } from '@/server/errors'

/** message is shown after success; secret is shown once and never stored. */
export type Saved = { message?: string; secret?: string } | undefined
export type FormAction = (form: FormData) => Promise<ActionResult<Saved>>
const Errors = createContext<Record<string, string>>({})

/** Keeps what was typed when the server refuses it, unlike a plain form action. */
export function ActionForm({ action, submit = 'Запази', variant, confirm, children, className, resetOnSuccess, buttonClassName }: {
  action: FormAction; submit?: string; variant?: Parameters<typeof buttonClass>[0]; confirm?: string; children?: ReactNode; className?: string; resetOnSuccess?: boolean; buttonClassName?: string
}) {
  const [state, setState] = useState<ActionResult<Saved> | null>(null)
  const [pending, start] = useTransition()
  const form = useErrorFocus(state)
  return (
    <Errors value={state && !state.ok ? (state.fields ?? {}) : {}}>
      <form
        ref={form} noValidate className={cx('space-y-5', className)}
        onSubmit={(e) => {
          e.preventDefault()
          if (pending || (confirm && !window.confirm(confirm))) return
          const data = new FormData(e.currentTarget)
          setState(null)
          start(async () => {
            const r = await action(data).catch((e: unknown): ActionResult<Saved> => {
              // Next signals a redirect by throwing; let it navigate.
              if (e && typeof e === 'object' && 'digest' in e && String(e.digest).startsWith('NEXT_')) throw e
              return { ok: false, error: 'Няма връзка. Опитайте отново.', code: 'offline' }
            })
            setState(r)
            if (r?.ok && resetOnSuccess) form.current?.reset()
          })
        }}
      >
        {children}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant={variant} disabled={pending} className={buttonClassName}>{submit}</Button>
          {state?.ok && !state.data?.secret && <p role="status" className="font-semibold text-sev-green">{state.data?.message ?? 'Записано.'}</p>}
        </div>
        {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
        {state?.ok && state.data?.secret && (
          <Notice tone="ok">
            <p>{state.data.message}</p>
            <code data-testid="secret" className="mt-2 block select-all break-all bg-white p-3 text-lg font-semibold">{state.data.secret}</code>
          </Notice>
        )}
      </form>
    </Errors>
  )
}

type Base = { name: string; label: string; hint?: string; optional?: boolean }
function useField(name: string) {
  const id = `${useId()}-${name}`
  const all = useContext(Errors)
  const error = all[name] ?? Object.entries(all).find(([k]) => k.startsWith(`${name}.`))?.[1]
  return { id, error, wired: { id, name, 'aria-invalid': !!error, 'aria-describedby': `${id}-d` } }
}
export function TextField({ name, label, hint, optional, className, ...rest }: Base & React.ComponentProps<'input'>) {
  const f = useField(name)
  return <Field id={f.id} label={label} hint={hint} optional={optional} error={f.error}><input {...f.wired} className={cx(inputClass, className)} {...rest} /></Field>
}
export function AreaField({ name, label, hint, optional, rows = 4, ...rest }: Base & React.ComponentProps<'textarea'>) {
  const f = useField(name)
  return <Field id={f.id} label={label} hint={hint} optional={optional} error={f.error}><textarea {...f.wired} rows={rows} className={inputClass} {...rest} /></Field>
}
export function SelectField({ name, label, hint, optional, options, ...rest }: Base & { options: readonly (readonly [string, string])[] } & React.ComponentProps<'select'>) {
  const f = useField(name)
  return <Field id={f.id} label={label} hint={hint} optional={optional} error={f.error}><select {...f.wired} className={inputClass} {...rest}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
}
export function CheckField({ label, ...rest }: { label: ReactNode } & React.ComponentProps<'input'>) {
  return <label className="flex min-h-12 cursor-pointer items-center gap-3 text-navy"><input type="checkbox" className="size-5 shrink-0 accent-navy" {...rest} />{label}</label>
}
export function ChecksField({ name, legend, options, defaults }: { name: string; legend: string; options: readonly (readonly [string, string])[]; defaults: string[] }) {
  const f = useField(name)
  return (
    <fieldset>
      <legend className="font-semibold text-navy">{legend}</legend>
      <div className="flex flex-wrap gap-x-6">{options.map(([v, l]) => <CheckField key={v} name={name} value={v} defaultChecked={defaults.includes(v)} label={l} />)}</div>
      {f.error && <p role="alert" className="text-sm font-semibold text-sev-red">{f.error}</p>}
    </fieldset>
  )
}
/** One of a few, each with a line that says what it means. */
export function ChoiceField({ name, legend, options, value }: { name: string; legend: string; options: readonly (readonly [string, string, string])[]; value: string }) {
  const f = useField(name)
  return (
    <fieldset>
      <legend className="font-semibold text-navy">{legend}</legend>
      {options.map(([v, l, about]) => (
        <label key={v} className="flex min-h-12 cursor-pointer items-start gap-3 py-2 text-navy">
          <input type="radio" name={name} value={v} defaultChecked={v === value} aria-describedby={`${f.id}-${v}`} className="mt-0.5 size-5 shrink-0 accent-navy" />
          <span><span className="block font-semibold">{l}</span><span id={`${f.id}-${v}`} className="block text-sm">{about}</span></span>
        </label>
      ))}
      {f.error && <p role="alert" className="text-sm font-semibold text-sev-red">{f.error}</p>}
    </fieldset>
  )
}
export function Switch({ action, on, label }: { action: (on: boolean) => Promise<ActionResult<Saved>>; on: boolean; label: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="shrink-0 text-right">
      <button
        type="button" role="switch" aria-checked={on} aria-label={label} disabled={pending}
        onClick={() => start(async () => { const r = await action(!on).catch(() => null); setError(r?.ok ? null : (r?.error ?? 'Няма връзка. Опитайте отново.')) })}
        className="inline-flex min-h-12 items-center gap-3 font-semibold text-navy disabled:opacity-50"
      >
        <span className="w-28 text-right">{on ? 'Одобрено' : 'Не се ползва'}</span>
        <span aria-hidden className={cx('relative h-7 w-12 rounded-full border-2 transition-colors', on ? 'border-navy bg-navy' : 'border-[#6b7683] bg-white')}>
          <span className={cx('absolute left-0.5 top-0.5 size-5 rounded-full transition-transform', on ? 'translate-x-5 bg-white' : 'bg-[#6b7683]')} />
        </span>
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-sev-red">{error}</p>}
    </div>
  )
}
