import type { Metadata } from 'next'
import { Badge, Card } from '@/components/ui'
import { formatScaled } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { getSetting } from '@/server/settings'
import { ActionForm, AreaField, CheckField, TextField } from '../action-form'
import { savePackageAction, savePriceRulesAction, saveVat } from '../actions'
import { PriceRows } from './price-rows'

export const metadata: Metadata = { title: 'Пакети и цени' }

export default async function Page() {
  await requirePage('admin')
  const [vat, packages] = await Promise.all([
    getSetting('vatRateBp'),
    db.package.findMany({ orderBy: { sortOrder: 'asc' }, include: { priceRules: { orderBy: [{ propertyType: 'asc' }, { areaOverDm2: { sort: 'asc', nulls: 'first' } }] } } }),
  ])
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Пакети и цени</h1>
      <p>Промяната важи за нови заявки. Подадените пазят своята цена.</p>
      <Card>
        <h2 className="mb-4 text-lg">ДДС</h2>
        <ActionForm action={saveVat}><div className="max-w-40"><TextField name="vat" label="Ставка, %" inputMode="decimal" defaultValue={formatScaled(vat, 2)} /></div></ActionForm>
      </Card>
      {packages.map((p) => (
        <Card key={p.id}>
          <h2 className="flex flex-wrap items-center gap-3 text-xl">{p.name}{!p.active && <Badge>Спрян</Badge>}{!p.priceRules.length && <Badge>По запитване</Badge>}</h2>
          <h3 className="mb-3 mt-5 text-base">Цени</h3>
          <ActionForm action={savePriceRulesAction.bind(null, p.id)} submit="Запази цените">
            <PriceRows
              vatRateBp={vat}
              rows={p.priceRules.map((r) => ({ type: r.propertyType, over: r.areaOverDm2 === null ? '' : formatScaled(r.areaOverDm2, 2), upTo: r.areaUpToDm2 === null ? '' : formatScaled(r.areaUpToDm2, 2), net: formatScaled(r.netCents, 2) }))}
            />
          </ActionForm>
          <details className="mt-6 border-t border-line pt-2">
            <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-12 items-center font-semibold text-navy">Описание и времетраене</summary>
            <ActionForm action={savePackageAction.bind(null, p.id)} className="pt-3">
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField name="name" label="Име" defaultValue={p.name} />
                <TextField name="audience" label="За кого" defaultValue={p.audience} />
                <TextField name="durationLabel" label="Време, както се вижда на сайта" defaultValue={p.durationLabel} />
                <TextField name="durationMin" label="Време в графика, минути" inputMode="numeric" defaultValue={p.durationMin} />
              </div>
              <AreaField name="includes" label="Включва" hint="Всяко на нов ред." defaultValue={p.includes.join('\n')} />
              <div className="flex flex-wrap gap-x-8"><CheckField name="featured" defaultChecked={p.featured} label="Основен пакет" /><CheckField name="active" defaultChecked={p.active} label="Предлага се на сайта" /></div>
            </ActionForm>
          </details>
        </Card>
      ))}
    </div>
  )
}
