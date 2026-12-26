import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { Badge, Card, cx, Notice } from '@/components/ui'
import { approvals, diffChecklists, groups } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import type { Checklist, Item } from '@/domain/checklist/types'
import { SEVERITY_LABEL } from '@/domain/labels'
import { requirePage } from '@/server/auth/session'
import { currentChecklist } from '@/server/config/checklist'
import { db } from '@/server/db'
import { ActionForm, AreaField, CheckField, SelectField, Switch, TextField } from '../../action-form'
import { addItemAction, approveAction, discardAction, editItemAction, editRuleAction, editSectionAction, publishAction } from '../../actions'

export const metadata: Metadata = { title: 'Въпросник' }
const TABS = [['approve', 'За одобрение'], ['questions', 'Въпроси'], ['rules', 'Правила и норми'], ['publish', 'Публикуване']] as const
const LEVELS = [['', 'Във всички пакети'], ['detailed', 'От Детайлна нагоре'], ['full', 'Само в Цялостна']] as const
const TYPE: Record<Item['type'], string> = {
  check: 'Да / Не', count: 'Бройка', number: 'Число', dimensions: 'Размери', dimensions2: 'Размери', choice: 'Избор', multi: 'Избор на няколко', condition: 'Състояние',
  text: 'Текст', photos: 'Снимки', photo: 'Снимка', repeater: 'Списък', room_ref: 'Помещение', yesno: 'Да / Не', auto: 'Изчислява се',
}
const PARAM: Record<string, string> = {
  toleranceMm: 'Допуск, мм', toleranceM2: 'Допуск, кв.м', minMm: 'Най-малко, мм', maxMm: 'Най-много, мм', minMmAbove20m: 'Най-малко над кота 20 м, мм', minWidthMm: 'Най-малка ширина, мм', minHeightMm: 'Най-малка височина, мм',
  living: 'Дневна, част от пода', bedroom: 'Спалня, част от пода', kitchen: 'Кухня, част от пода',
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePage('admin')
  const { id } = await params
  const q = await searchParams
  const v = z.uuid().safeParse(id).success ? await db.checklistVersion.findUnique({ where: { id } }) : null
  if (!v) notFound()
  const draft = !v.publishedAt
  const c = parseChecklist(v.content)
  const tabs = TABS.filter(([k]) => draft || k !== 'publish')
  const tab = tabs.find(([k]) => k === q.tab)?.[0] ?? 'approve'
  const base = `/admin/settings/checklist/${v.id}`
  return (
    <div className="space-y-6">
      <Link href="/admin/settings/checklist" className="inline-flex min-h-12 items-center text-navy underline underline-offset-4">Към всички версии</Link>
      <h1 className="text-2xl sm:text-3xl">{draft ? 'Чернова на въпросника' : `Версия ${v.version}: ${v.label}`}</h1>
      {draft ? <Notice>Промените се записват веднага в черновата. Огледите ги виждат след публикуване.</Notice> : <Notice>Публикувана версия, само за преглед.</Notice>}
      <nav aria-label="Части на въпросника" className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map(([k, l]) => <Link key={k} href={`${base}?tab=${k}`} aria-current={tab === k ? 'page' : undefined} className={cx('flex min-h-12 shrink-0 items-center whitespace-nowrap border-b-3 px-4 text-navy', tab === k ? 'border-sand font-bold' : 'border-transparent')}>{l}</Link>)}
      </nav>
      {tab === 'approve' && <Approve c={c} versionId={v.id} draft={draft} />}
      {tab === 'questions' && <Questions c={c} versionId={v.id} draft={draft} base={base} group={typeof q.g === 'string' ? q.g : ''} />}
      {tab === 'rules' && <Rules c={c} versionId={v.id} draft={draft} />}
      {tab === 'publish' && <Publish c={c} versionId={v.id} label={v.label} />}
    </div>
  )
}
type P = { c: Checklist; versionId: string; draft: boolean }

function Approve({ c, versionId, draft }: P) {
  const list = approvals(c)
  return (
    <>
      <p>Добавени са извън чек-листа на екипа. Не се ползват в оглед, докато инженер не ги прегледа и не ги включите тук.</p>
      <ul className="rounded-card border border-line bg-white">
        {list.map((a) => (
          <li key={`${a.kind}:${a.key}:${a.field}`} className="flex flex-col gap-2 border-b border-line px-5 py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div><p className="font-semibold text-navy">{a.title}</p><p className="text-sm">{a.where}{a.note && `. ${a.note}`}</p></div>
            {draft ? <Switch on={a.approved} label={`Одобрено, ${a.title}`} action={approveAction.bind(null, versionId, a.kind, a.key, a.field)} /> : <Badge className="self-start">{a.approved ? 'Одобрено' : 'Не се ползва'}</Badge>}
          </li>
        ))}
      </ul>
    </>
  )
}

function Questions({ c, versionId, draft, base, group }: P & { base: string; group: string }) {
  const all = groups(c)
  const g = all.find((x) => x.id === group) ?? all[0]!
  return (
    <div className="gap-8 md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Раздели" className="mb-5 flex gap-1 overflow-x-auto md:mb-0 md:block">
        {all.map((x) => <Link key={x.id} href={`${base}?tab=questions&g=${encodeURIComponent(x.id)}`} aria-current={x.id === g.id ? 'true' : undefined} className={cx('flex min-h-12 shrink-0 items-center whitespace-nowrap rounded px-3 text-navy md:whitespace-normal md:py-1.5', x.id === g.id ? 'bg-warm-2 font-bold' : 'hover:bg-warm-2')}>{x.title}</Link>)}
      </nav>
      <div key={g.id} className="min-w-0 space-y-5">
        <h2 className="text-xl">{g.title}</h2>
        {g.section && draft && (
          <details className="rounded-card border border-line bg-white px-5">
            <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-12 items-center font-semibold text-navy">Настройки на раздела</summary>
            <ActionForm action={editSectionAction.bind(null, versionId, g.section.key)} className="pb-5">
              <TextField name="title" label="Заглавие" defaultValue={g.section.title} />
              <SelectField name="minPackage" label="Пакет" options={LEVELS} defaultValue={g.section.minPackage === 'basic' ? '' : (g.section.minPackage ?? '')} />
              <CheckField name="enabled" label="Разделът се пита" defaultChecked={g.section.enabled !== false} />
            </ActionForm>
          </details>
        )}
        <ul className="rounded-card border border-line bg-white">
          {g.items.map((i) => {
            const about = [TYPE[i.type], i.minPackage && LEVELS.find(([k]) => k === i.minPackage)?.[1], i.type === 'check' && (i.onNo === 'finding' ? `„Не“ прави констатация, ${SEVERITY_LABEL[i.severity ?? 'yellow'].toLowerCase()}` : '„Не“ само се отбелязва'), i.showIf && 'при условие'].filter(Boolean).join('. ')
            const state = i.enabled === false ? 'Изключен' : (i.proposed || i.draft) && !i.approved ? 'За одобрение' : null
            const head = <span className="min-w-0"><span className="block font-semibold text-navy">{i.label}</span><span className="text-sm">{about}</span></span>
            return (
              <li key={i.key} className="border-b border-line px-5 last:border-b-0">
                {draft && i.type !== 'auto' ? (
                  <details>
                    <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-14 items-center py-3">{head}{state && <Badge className="shrink-0">{state}</Badge>}</summary>
                    <ActionForm action={editItemAction.bind(null, versionId, i.key)} className="pb-6 pt-1">
                      <AreaField name="label" label="Текст на въпроса" rows={2} defaultValue={i.label} hint={i.type === 'check' ? '„Да“ винаги значи, че е наред.' : undefined} />
                      <SelectField name="minPackage" label="Пакет" options={LEVELS} defaultValue={i.minPackage === 'basic' ? '' : (i.minPackage ?? '')} />
                      {i.type === 'check' && (
                        <div className="grid gap-5 sm:grid-cols-2">
                          <SelectField name="onNo" label="При отговор „Не“" options={[['finding', 'Прави констатация'], ['info', 'Само отбелязва']]} defaultValue={i.onNo ?? 'info'} />
                          <SelectField name="severity" label="Предложено ниво" options={[['', 'Без'], ['yellow', 'Жълто'], ['red', 'Червено']]} defaultValue={i.severity ?? ''} />
                        </div>
                      )}
                      {i.options && <AreaField name="options" label="Отговори" hint="Всеки на нов ред." rows={i.options.length + 1} defaultValue={i.options.join('\n')} />}
                      <CheckField name="enabled" label="Въпросът се пита" defaultChecked={i.enabled !== false} />
                    </ActionForm>
                  </details>
                ) : <div className="flex min-h-14 items-center justify-between gap-4 py-3">{head}{state && <Badge className="shrink-0">{state}</Badge>}</div>}
              </li>
            )
          })}
        </ul>
        {draft && (
          <Card>
            <h3 className="mb-4 text-lg">Нов въпрос в „{g.title}“</h3>
            <ActionForm action={addItemAction.bind(null, versionId, g.id)} submit="Добави" resetOnSuccess>
              <TextField name="label" label="Текст на въпроса" />
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectField name="type" label="Вид отговор" options={[['check', 'Да / Не, с констатация'], ['yesno', 'Да / Не, само информация'], ['text', 'Текст'], ['choice', 'Избор от списък'], ['photos', 'Снимки']]} />
                <SelectField name="minPackage" label="Пакет" options={LEVELS} />
              </div>
              <AreaField name="options" label="Отговори при избор от списък" optional hint="Всеки на нов ред." rows={3} />
            </ActionForm>
          </Card>
        )}
      </div>
    </div>
  )
}

function Rules({ c, versionId, draft }: P) {
  return (
    <>
      <p>Правилото предлага констатация и без потвърждение. Нормата се цитира в доклада само след потвърждение от инженер.</p>
      {c.rules.map((r) => (
        <Card key={r.key} className="space-y-4">
          <h2 className="text-lg">{r.text}</h2>
          {!r.confirmed && <Notice tone="warn">Нормата чака потвърждение от инженер</Notice>}
          <p className="text-sm">Ниво: {typeof r.severity === 'string' ? SEVERITY_LABEL[r.severity] : `ново строителство ${SEVERITY_LABEL[r.severity.new].toLowerCase()}, старо ${SEVERITY_LABEL[r.severity.old].toLowerCase()}`}.{r.norm && ` Норма: ${r.norm}.`}{r.note && ` ${r.note}`}</p>
          {draft && (
            <details>
              <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-12 items-center font-semibold text-navy">Редактирай или потвърди</summary>
              <ActionForm action={editRuleAction.bind(null, versionId, r.key)} className="pt-2">
                <TextField name="text" label="Описание" defaultValue={r.text} hint={r.params ? 'Ако смените числата, поправете и тук.' : undefined} />
                {r.params && <div className="grid gap-5 sm:grid-cols-2">{Object.entries(r.params).map(([k, n]) => <TextField key={k} name={`params.${k}`} label={PARAM[k] ?? k} inputMode="decimal" defaultValue={String(n).replace('.', ',')} />)}</div>}
                <TextField name="norm" label="Норма" optional defaultValue={r.norm} hint="Цитира се точно така." />
                <CheckField name="confirmed" label="Инженер е проверил и потвърждава нормата" defaultChecked={r.confirmed} />
              </ActionForm>
            </details>
          )}
        </Card>
      ))}
    </>
  )
}

async function Publish({ c, versionId, label }: { c: Checklist; versionId: string; label: string }) {
  const base = await currentChecklist()
  const diff = base ? diffChecklists(parseChecklist(base.content), c) : []
  return (
    <>
      <h2 className="text-lg">Какво се променя: {diff.length}</h2>
      {diff.length === 0 ? <p>Черновата е същата като публикуваната версия.</p> : (
        <ul className="rounded-card border border-line bg-white">{diff.map((d, i) => <li key={i} className="border-b border-line px-5 py-3 last:border-b-0"><span className="font-semibold text-navy">{d.title}</span> <span className="text-sm">({d.where}): {d.what.join(', ')}</span></li>)}</ul>
      )}
      {diff.length > 0 && (
        <Card>
          <ActionForm action={publishAction.bind(null, versionId)} submit="Публикувай" confirm="След публикуване версията не се променя. Новите огледи тръгват с нея. Продължавате ли?">
            <TextField name="label" label="Име на версията" defaultValue={label} />
          </ActionForm>
        </Card>
      )}
      <ActionForm action={discardAction.bind(null, versionId)} submit="Изтрий черновата" variant="quiet" confirm="Всички промени в черновата се губят. Продължавате ли?" />
    </>
  )
}
