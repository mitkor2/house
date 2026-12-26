import type { Metadata } from 'next'
import { Badge, Card } from '@/components/ui'
import { groups } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import { DUE_LABEL } from '@/domain/labels'
import { requirePage } from '@/server/auth/session'
import { currentChecklist } from '@/server/config/checklist'
import { db } from '@/server/db'
import { ActionForm, AreaField, CheckField, SelectField, TextField } from '../action-form'
import { deleteRecommendationAction, saveRecommendationAction } from '../actions'

export const metadata: Metadata = { title: 'Препоръки' }
type Value = { matchKey: string | null; title: string; text: string; specialist: string | null; due: string | null; active: boolean }

export default async function Page() {
  await requirePage('admin')
  const [rows, version] = await Promise.all([db.recommendationTemplate.findMany({ orderBy: [{ active: 'desc' }, { title: 'asc' }] }), currentChecklist()])
  const c = version && parseChecklist(version.content)
  const targets: [string, string][] = [
    ['', 'За всяка констатация'],
    ...(c ? c.rules.map((r): [string, string] => [r.key, `Правило: ${r.text}`]) : []),
    ...(c ? groups(c).flatMap((g) => g.items.filter((i) => i.type === 'check' || i.type === 'condition').map((i): [string, string] => [i.key, `${g.title}: ${i.label}`])) : []),
  ]
  const name = new Map(targets)
  const fields = (v?: Value) => {
    // A key from an older questionnaire stays selectable, so saving does not lose it.
    const options = v?.matchKey && !name.has(v.matchKey) ? [...targets, [v.matchKey, `Стар въпрос: ${v.matchKey}`] as [string, string]] : targets
    return (
      <>
        <TextField name="title" label="Заглавие" defaultValue={v?.title} />
        <AreaField name="text" label="Препоръка" defaultValue={v?.text} hint="Без цени за ремонт." />
        <SelectField name="matchKey" label="Предлага се при" options={options} defaultValue={v?.matchKey ?? ''} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="specialist" label="Специалист" optional defaultValue={v?.specialist ?? ''} />
          <SelectField name="due" label="Срок" options={[['', 'Без срок'], ...Object.entries(DUE_LABEL)]} defaultValue={v?.due ?? ''} />
        </div>
        <CheckField name="active" label="Предлага се" defaultChecked={v?.active ?? true} />
      </>
    )
  }
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Препоръки</h1>
      <p>Готови текстове, които се предлагат към констатациите. Инженерът и проверяващият ги редактират за всеки оглед.</p>
      {rows.length === 0 ? <p className="rounded-card border border-line bg-white shadow-card p-5">Още няма готови препоръки.</p> : (
        <div className="rounded-card border border-line bg-white shadow-card">
          {rows.map((r) => (
            <details key={r.id} className="border-b border-line px-5 last:border-b-0">
              <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-14 items-center py-3"><span><span className="block font-semibold text-navy">{r.title}</span><span className="text-sm">{name.get(r.matchKey ?? '') ?? r.matchKey}</span></span>{!r.active && <Badge>Спряна</Badge>}</summary>
              <div className="space-y-4 pb-6">
                <ActionForm action={saveRecommendationAction.bind(null, r.id)}>{fields(r)}</ActionForm>
                <ActionForm action={deleteRecommendationAction.bind(null, r.id)} submit="Изтрий" variant="quiet" confirm="Да изтрием ли тази препоръка? Текстът в готовите доклади остава." />
              </div>
            </details>
          ))}
        </div>
      )}
      <Card>
        <h2 className="mb-4 text-lg">Нова препоръка</h2>
        <ActionForm action={saveRecommendationAction.bind(null, null)} submit="Добави" resetOnSuccess>{fields()}</ActionForm>
      </Card>
    </div>
  )
}
