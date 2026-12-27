'use client'
import { ACCESS_LABEL, PROPERTY_LABEL } from '@/domain/labels'
import { saveDetailsAction, saveInternalAction } from './actions'
import { ChoiceField, TextField } from './autosave'

export type DetailValues = {
  type: 'apartment' | 'house' | null; city: string; district: string; address: string; area: string; floor: string; entranceBell: string; accessPerson: string; parkingNote: string
  hasGas: boolean | null; hasTerrace: boolean | null; terraceEnclosed: boolean | null; basementAccess: boolean | null; roofAccess: boolean | null; hasPlan: boolean | null
  accessBy: 'client' | 'broker' | 'owner' | null; packageId: string | null; email: string
}
const YES_NO = [[true, 'Да'], [false, 'Не']] as const
const entries = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][]

export function DetailsForm({ requestId, values: v, packages, packageLocked, locked, children }: { requestId: string; values: DetailValues; packages: { id: string; name: string }[]; packageLocked: boolean; locked: boolean; children?: React.ReactNode }) {
  const save = <K extends keyof DetailValues>(key: K) => (value: DetailValues[K]) => saveDetailsAction(requestId, { [key]: value })
  const text = (key: 'city' | 'district' | 'address' | 'area' | 'floor' | 'entranceBell' | 'accessPerson' | 'parkingNote' | 'email', label: string, more: { hint?: string; inputMode?: 'decimal' | 'email'; type?: string; maxLength?: number } = {}) =>
    <TextField id={`d-${key}`} label={label} initial={v[key]} save={save(key)} disabled={locked} {...more} />
  const yesNo = (key: 'hasGas' | 'hasTerrace' | 'terraceEnclosed' | 'basementAccess' | 'roofAccess' | 'hasPlan', label: string) =>
    <ChoiceField label={label} options={YES_NO} initial={v[key]} save={save(key)} disabled={locked} />

  return (
    <div className="space-y-5">
      <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        {text('city', 'Населено място', { maxLength: 100 })}
        {text('address', 'Адрес', { maxLength: 300 })}
        <ChoiceField label="Вид имот" options={entries(PROPERTY_LABEL)} initial={v.type} save={(x) => saveDetailsAction(requestId, { type: x ?? undefined })} required disabled={locked} />
        {text('area', 'Площ, кв.м', { inputMode: 'decimal' })}
        <div className="sm:col-span-2">
          <ChoiceField label="Пакет" options={packages.map((p) => [p.id, p.name] as const)} initial={v.packageId} save={save('packageId')} disabled={locked || packageLocked} />
          {packageLocked && !locked && <p className="text-sm">Огледът е започнал и пакетът не се сменя.</p>}
        </div>
        <div className="sm:col-span-2">{text('email', 'Имейл на клиента', { type: 'email', inputMode: 'email', maxLength: 200, hint: 'На него изпращаме часа и доклада.' })}</div>
      </div>
      {children}
      <details>
        <summary className="flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Още данни за имота (по желание)</summary>
        <div className="grid gap-x-6 gap-y-5 pt-2 sm:grid-cols-2">
          {text('district', 'Квартал', { maxLength: 100 })}
          {text('floor', 'Етаж')}
          {text('entranceBell', 'Вход и звънец', { maxLength: 200 })}
          {text('parkingNote', 'Паркиране', { maxLength: 300 })}
          <ChoiceField label="Кой отваря" options={entries(ACCESS_LABEL)} initial={v.accessBy} save={save('accessBy')} disabled={locked} />
          {text('accessPerson', 'Име и телефон на отварящия', { maxLength: 200 })}
          {yesNo('hasGas', 'Има ли газ')}
          {yesNo('hasTerrace', 'Има ли тераса')}
          {v.hasTerrace !== false && yesNo('terraceEnclosed', 'Усвоена ли е терасата')}
          {yesNo('basementAccess', 'Достъп до мазето')}
          {yesNo('roofAccess', 'Достъп до покрива')}
          {yesNo('hasPlan', 'Има ли чертеж или проект')}
        </div>
      </details>
    </div>
  )
}

export function TeamNote({ requestId, note, locked }: { requestId: string; note: string; locked: boolean }) {
  return <TextField id="i-note" disabled={locked} label="Бележка за екипа" hint="Клиентът не я вижда." area initial={note} save={(internalNote) => saveInternalAction(requestId, { internalNote })} maxLength={4000} />
}
/** INTERNAL money. */
export function MoneyForm({ requestId, values: v, partner, locked }: { requestId: string; locked: boolean; values: { engineerFee: string; partnerDiscount: string }; partner: string | null }) {
  const save = (key: keyof typeof v) => (value: string) => saveInternalAction(requestId, { [key]: value })
  return (
    <div className="space-y-5">
      <TextField id="i-fee" disabled={locked} label="Възнаграждение на инженера, €" inputMode="decimal" initial={v.engineerFee} save={save('engineerFee')} />
      {(partner || v.partnerDiscount) && <TextField id="i-discount" disabled={locked} label="Партньорска отстъпка, €" inputMode="decimal" initial={v.partnerDiscount} save={save('partnerDiscount')} hint={partner ? `Партньор: ${partner}` : undefined} />}
    </div>
  )
}
