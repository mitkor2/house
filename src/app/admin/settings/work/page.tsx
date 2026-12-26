import type { Metadata } from 'next'
import { Card } from '@/components/ui'
import { placeName } from '@/domain/site'
import { requirePage } from '@/server/auth/session'
import { getSetting } from '@/server/settings'
import { ActionForm, AreaField, ChecksField, TextField } from '../action-form'
import { saveRegions, saveWork } from '../actions'

export const metadata: Metadata = { title: 'Региони и време' }
const DAYS = [['1', 'Понеделник'], ['2', 'Вторник'], ['3', 'Сряда'], ['4', 'Четвъртък'], ['5', 'Петък'], ['6', 'Събота'], ['7', 'Неделя']] as const

export default async function Page() {
  await requirePage('admin')
  const [hours, travel, regions] = await Promise.all([getSetting('workingHours'), getSetting('travelMinutes'), getSetting('regions')])
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Региони и време</h1>
      <Card>
        <h2 className="mb-4 text-lg">Работно време</h2>
        <ActionForm action={saveWork}>
          <ChecksField name="days" legend="Работни дни" options={DAYS} defaults={hours.days.map(String)} />
          <div className="grid gap-5 sm:grid-cols-3">
            <TextField name="from" label="От" type="time" defaultValue={hours.from} />
            <TextField name="to" label="До" type="time" defaultValue={hours.to} />
            <TextField name="travel" label="Време за път, минути" inputMode="numeric" defaultValue={travel} hint="Добавя се след всеки оглед." />
          </div>
        </ActionForm>
      </Card>
      <Card>
        <h2 className="mb-4 text-lg">Региони</h2>
        <ActionForm action={saveRegions}>
          <AreaField name="regions" label="Градове и области, в които работите" hint="Всеки на нов ред. Заявка извън списъка се приема с етикет „Извън района“." rows={14} defaultValue={regions.map(placeName).join('\n')} />
        </ActionForm>
      </Card>
    </div>
  )
}
