'use client'
import { useActionState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import { changePassword } from './actions'

export function PasswordForm() {
  const [state, submit, pending] = useActionState(changePassword, null)
  const fields = state && !state.ok ? state.fields : undefined
  const input = (id: 'current' | 'next' | 'repeat', label: string, autoComplete: string, hint?: string) => (
    <Field id={id} label={label} hint={hint} error={fields?.[id]}>
      <input id={id} name={id} type="password" autoComplete={autoComplete} required aria-describedby={`${id}-d`} aria-invalid={!!fields?.[id]} className={inputClass} />
    </Field>
  )
  return (
    <form ref={useErrorFocus(state)} action={submit} className="space-y-5">
      {state && !state.ok && !fields && <Notice tone="error">{state.error}</Notice>}
      {input('current', 'Сегашна парола', 'current-password')}
      {input('next', 'Нова парола', 'new-password', 'Поне 12 знака.')}
      {input('repeat', 'Нова парола още веднъж', 'new-password')}
      <Button type="submit" disabled={pending} className="w-full">Смени паролата</Button>
    </form>
  )
}
