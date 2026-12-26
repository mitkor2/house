'use client'
import { useActionState, useState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import { deletePartner, savePartner } from './actions'

const KINDS = { broker: 'Брокер', agency: 'Агенция', credit_consultant: 'Кредитен консултант', other: 'Друго' } as const
export type PartnerInput = { id: string; name: string; code: string; kind: string; contact: string; discount: string; active: boolean }

export function PartnerForm({ partner }: { partner: PartnerInput | null }) {
  const [state, submit, pending] = useActionState(savePartner.bind(null, partner?.id ?? null), null)
  // Controlled, because React resets an uncontrolled form after every action, also after a refused one.
  const [v, setV] = useState(partner ?? { name: '', code: '', kind: 'agency', contact: '', discount: '', active: true })
  const errors = state && !state.ok ? state.fields ?? {} : {}
  const text = (name: 'name' | 'code' | 'contact' | 'discount') => ({
    id: name, name, value: v[name], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [name]: e.target.value }),
    'aria-describedby': `${name}-d`, 'aria-invalid': !!errors[name], className: inputClass,
  })
  return (
    <form ref={useErrorFocus(state)} action={submit} className="space-y-5">
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      <Field id="name" label="Име" error={errors.name}><input {...text('name')} required maxLength={200} /></Field>
      <Field id="code" label="Код за линка" hint="Латински букви, цифри и тире. Пример: IMOTI-1. Смяната спира стария линк." error={errors.code}><input {...text('code')} required maxLength={30} autoCapitalize="characters" /></Field>
      <Field id="kind" label="Вид">
        <select id="kind" name="kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} className={inputClass}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </Field>
      <Field id="contact" label="Контакт" optional error={errors.contact}><input {...text('contact')} maxLength={500} /></Field>
      <Field id="discount" label="Отстъпка на оглед, €" optional hint="Вътрешна сума. Вижда я само админ." error={errors.discount}><input {...text('discount')} inputMode="decimal" /></Field>
      <label className="flex min-h-12 items-center gap-3"><input type="checkbox" name="active" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} className="size-6 shrink-0 accent-navy" />Активен: линкът му се отчита</label>
      <Button type="submit" disabled={pending}>Запази</Button>
    </form>
  )
}
export function DeletePartner({ id }: { id: string }) {
  const [state, submit, pending] = useActionState(deletePartner.bind(null, id), null)
  const [sure, setSure] = useState(false)
  return (
    <form action={submit} className="space-y-3">
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      {sure ? <div className="flex flex-wrap gap-3"><Button type="submit" variant="danger" disabled={pending}>Да, изтрий партньора</Button><Button variant="secondary" onClick={() => setSure(false)}>Не</Button></div>
        : <Button variant="secondary" onClick={() => setSure(true)}>Изтрий партньора</Button>}
    </form>
  )
}
export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code className="break-all text-sm text-navy">{url}</code>
      <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(url).then(() => setDone(true), () => {}); setTimeout(() => setDone(false), 2000) }}>
        <span aria-live="polite">{done ? 'Копирано' : 'Копирай линка'}</span>
      </Button>
    </div>
  )
}
