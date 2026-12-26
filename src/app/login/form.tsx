'use client'
import { useActionState, useState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { login, verifyCode } from './actions'

export function LoginForm() {
  const [state, submit, pending] = useActionState(login, null)
  // Controlled, because React resets an uncontrolled form after a refused login.
  const [email, setEmail] = useState('')
  return (
    <form action={submit} className="space-y-5">
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      <Field id="email" label="Имейл"><input id="email" name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} /></Field>
      <Field id="password" label="Парола"><input id="password" name="password" type="password" autoComplete="current-password" required className={inputClass} /></Field>
      <Button type="submit" disabled={pending} className="w-full">Вход</Button>
    </form>
  )
}
export function CodeForm() {
  const [state, submit, pending] = useActionState(verifyCode, null)
  return (
    <form action={submit} className="space-y-5">
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      <Field id="code" label="Код от приложението" hint="6 цифри, сменят се на 30 секунди.">
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus aria-describedby="code-d" className={inputClass} />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">Продължи</Button>
    </form>
  )
}
