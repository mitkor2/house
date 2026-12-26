'use client'
import { Card } from '@/components/ui'
import { ACCESS_LABEL, PROPERTY_LABEL } from '@/domain/labels'
import { saveDetailsAction, saveInternalAction } from './actions'
import { ChoiceField, TextField } from './autosave'

export type DetailValues = {
  type: 'apartment' | 'house'; city: string; district: string; address: string; area: string; floor: string; entranceBell: string; accessPerson: string; parkingNote: string
  hasGas: boolean | null; hasTerrace: boolean | null; terraceEnclosed: boolean | null; basementAccess: boolean | null; roofAccess: boolean | null; hasPlan: boolean | null
  accessBy: 'client' | 'broker' | 'owner' | null; packageId: string | null; email: string
}
const YES_NO = [[true, 'Да'], [false, 'Не']] as const
const entries = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][]

export function DetailsForm({ requestId, values: v, packages, packageLocked, locked }: { requestId: string; values: DetailValues; packages: { id: string; name: string }[]; packageLocked: boolean; locked: boolean }) {
  const save = <K extends keyof DetailValues>(key: K) => (value: DetailValues[K]) => saveDetailsAction(requestId, { [key]: value })
  const text = (key: 'city' | 'district' | 'address' | 'area' | 'floor' | 'entranceBell' | 'accessPerson' | 'parkingNote' | 'email', label: string, more: { hint?: string; inputMode?: 'decimal' | 'email'; type?: string; maxLength?: number } = {}) =>
    <TextField id={`d-${key}`} label={label} initial={v[key]} save={save(key)} disabled={locked} {...more} />
  const yesNo = (key: 'hasGas' | 'hasTerrace' | 'terraceEnclosed' | 'basementAccess' | 'roofAccess' | 'hasPlan', label: string) =>
    <ChoiceField label={label} options={YES_NO} initial={v[key]} save={save(key)} disabled={locked} />

  const asked = [v.address, v.area, v.floor, v.entranceBell, v.accessBy, v.parkingNote, v.hasGas, v.hasTerrace, v.hasTerrace === false ? false : v.terraceEnclosed, v.basementAccess, v.roofAccess, v.hasPlan, v.packageId, v.email]
  const open = asked.filter((x) => x === null || x === '').length
  return (
    <Card className="space-y-6">
      <div>
        <h2 className="text-xl">За уточняване</h2>
        <p>{open ? `Остават ${open} от ${asked.length}. Всяко поле се записва само.` : 'Всичко е попълнено.'}</p>
      </div>
      <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        <div className="sm:col-span-2">{text('address', 'Точен адрес', { hint: 'Улица, номер, блок, вход, апартамент.', maxLength: 300 })}</div>
        {text('city', 'Населено място', { maxLength: 100 })}
        {text('district', 'Квартал', { maxLength: 100 })}
        <ChoiceField label="Вид имот" options={entries(PROPERTY_LABEL)} initial={v.type} save={(x) => saveDetailsAction(requestId, { type: x ?? undefined })} required disabled={locked} />
        <div className="grid grid-cols-2 gap-4">
          {text('area', 'Площ, кв.м', { inputMode: 'decimal' })}
          {text('floor', 'Етаж')}
        </div>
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
        <div className="sm:col-span-2">
          <ChoiceField label="Предпочитан пакет" options={packages.map((p) => [p.id, p.name] as const)} initial={v.packageId} save={save('packageId')} disabled={locked || packageLocked} />
          {packageLocked && !locked && <p className="text-sm">Огледът е започнал и пакетът не се сменя.</p>}
        </div>
        <div className="sm:col-span-2">{text('email', 'Имейл на клиента', { type: 'email', inputMode: 'email', maxLength: 200, hint: 'За потвърждение на часа и за доклада.' })}</div>
      </div>
    </Card>
  )
}

export function InternalForm({ requestId, values: v, partner, locked }: { requestId: string; locked: boolean; values: { internalNote: string; engineerFee: string; partnerDiscount: string }; partner: string | null }) {
  const save = (key: keyof typeof v) => (value: string) => saveInternalAction(requestId, { [key]: value })
  return (
    <Card className="space-y-5">
      <div>
        <h2 className="text-xl">Вътрешно</h2>
        <p className="text-sm">Вижда се само от админ.</p>
      </div>
      <TextField id="i-note" disabled={locked} label="Вътрешна бележка" area initial={v.internalNote} save={save('internalNote')} maxLength={4000} />
      <TextField id="i-fee" disabled={locked} label="Възнаграждение на инженера, €" inputMode="decimal" initial={v.engineerFee} save={save('engineerFee')} />
      <TextField id="i-discount" disabled={locked} label="Партньорска отстъпка, €" inputMode="decimal" initial={v.partnerDiscount} save={save('partnerDiscount')} hint={partner ? `Партньор: ${partner}` : undefined} />
    </Card>
  )
}
