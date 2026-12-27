'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { formErrors, type FormErrors } from '@/domain/form-errors'
import { callRequestSchema } from '@/domain/request-form'
import { addCallRequestAction } from './actions'

export function NewRequestForm() {
  const router = useRouter()
  const [errors, setErrors] = useState<FormErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(form: HTMLFormElement) {
    const f = new FormData(form)
    const input = { name: String(f.get('name')), phone: String(f.get('phone')), note: String(f.get('note')) }
    const show = (e: FormErrors) => { setErrors(e); requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()) }
    setFailure(null)
    const problems = formErrors(callRequestSchema, input)
    show(problems)
    if (Object.keys(problems).length) return
    setBusy(true)
    try {
      const r = await addCallRequestAction(input)
      if (r.ok) return router.push(`/admin/requests/${r.data.id}`)
      if (r.fields) show(r.fields)
      setFailure(r.error)
    } catch {
      setFailure('Няма връзка. Нищо не е изгубено, опитайте отново.')
    }
    setBusy(false)
  }
  const field = (k: string) => ({ id: k, name: k, 'aria-invalid': !!errors[k], 'aria-describedby': `${k}-d`, className: inputClass })
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(e.currentTarget) }}>
      {failure && <Notice tone="error">{failure}</Notice>}
      <Field id="name" label="Име" error={errors.name}><input {...field('name')} maxLength={120} autoComplete="off" /></Field>
      <Field id="phone" label="Телефон" error={errors.phone}><input {...field('phone')} type="tel" inputMode="tel" maxLength={40} autoComplete="off" /></Field>
      <Field id="note" label="Какво иска клиентът" optional error={errors.note}><textarea {...field('note')} rows={3} maxLength={2000} /></Field>
      <Button type="submit" disabled={busy} className="min-h-14 w-full sm:w-auto sm:px-10">{busy ? 'Записване…' : 'Запиши и продължи'}</Button>
    </form>
  )
}
