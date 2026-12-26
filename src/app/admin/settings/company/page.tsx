import type { Metadata } from 'next'
import { Card, Notice } from '@/components/ui'
import { internationalPhone } from '@/domain/site'
import { requirePage } from '@/server/auth/session'
import { getSetting } from '@/server/settings'
import { ActionForm, AreaField, TextField } from '../action-form'
import { saveCompany, saveReport, saveRetention } from '../actions'

export const metadata: Metadata = { title: 'Фирма и доклад' }

export default async function Page() {
  await requirePage('admin')
  const [company, contactPhone, teamEmail, scope, linkDays, retention] = await Promise.all([
    getSetting('company'), getSetting('contactPhone'), getSetting('teamEmail'), getSetting('reportScopeText'), getSetting('reportLinkDays'), getSetting('retentionMonths'),
  ])
  const hint = (v: string) => (v ? undefined : 'За попълване.')
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Фирма и доклад</h1>
      <Card>
        <h2 className="mb-4 text-lg">Данни на фирмата</h2>
        <ActionForm action={saveCompany}>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField name="name" label="Фирма" defaultValue={company.name} hint={hint(company.name)} />
            <TextField name="uic" label="ЕИК" inputMode="numeric" defaultValue={company.uic} hint={hint(company.uic)} />
            <TextField name="address" label="Адрес" defaultValue={company.address} hint={hint(company.address)} />
            <TextField name="phone" label="Телефон за документи" defaultValue={company.phone} hint={hint(company.phone)} />
            <TextField name="email" label="Имейл за клиенти" type="email" defaultValue={company.email} hint={hint(company.email)} />
            <TextField name="contactPhone" label="Телефон на сайта" type="tel" defaultValue={internationalPhone(contactPhone)} />
            <TextField name="teamEmail" label="Имейл на екипа" type="email" defaultValue={teamEmail} hint={teamEmail ? undefined : 'Тук идват новите заявки. Докато е празно, ги получават активните админи.'} />
          </div>
        </ActionForm>
      </Card>
      <Card>
        <h2 className="mb-4 text-lg">Доклад</h2>
        <ActionForm action={saveReport}>
          <AreaField name="reportScopeText" label="Обхват на доклада" rows={6} defaultValue={scope} hint="Влиза в новите доклади. Одобрените не се променят." />
          <div className="max-w-60"><TextField name="reportLinkDays" label="Валидност на линка, дни" inputMode="numeric" defaultValue={linkDays} /></div>
        </ActionForm>
      </Card>
      <Card>
        <h2 className="mb-4 text-lg">Срок за пазене на данни</h2>
        {retention === null && <div className="mb-5"><Notice tone="warn">Срокът не е въведен. Данните на клиентите се пазят безсрочно. Уточнете го с юрист.</Notice></div>}
        <ActionForm action={saveRetention} confirm="Данните на клиенти по приключени заявки, по-стари от срока, се изтриват автоматично всяка нощ. Да запазим ли промяната?">
          <div className="max-w-60"><TextField name="retentionMonths" label="Месеци след приключване" inputMode="numeric" defaultValue={retention ?? ''} hint="Празно значи без срок." /></div>
        </ActionForm>
      </Card>
    </div>
  )
}
