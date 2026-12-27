import type { Metadata } from 'next'
import Link from 'next/link'
import { StaffShell } from '@/components/staff-shell'
import { Icon } from '@/components/icons'
import { Button, buttonClass, ButtonLink, Card, cx, Empty, Field, inputClass, PageHead, Segmented, StatusBadge } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { STATUSES } from '@/domain/requests'
import { formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { boardRequests, filtersSchema, listRequests, recentRequestIds, type Filters, type RequestRow } from '@/server/requests/list'
import { Flags, PhoneLink, placeLine, priceText, propertyLine, RequestCard } from './ui'
import { NewRequestWatcher } from './watcher'

export const metadata: Metadata = { title: 'Заявки' }

function href(f: Filters, over: Partial<Filters> = {}) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...f, page: 1, ...over }))
    if (v !== undefined && v !== '' && !(k === 'page' && v === 1) && !(k === 'view' && v === 'table')) p.set(k, String(v))
  return `/admin/requests${p.size ? `?${p}` : ''}`
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePage('admin')
  const f = filtersSchema.parse(Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined])))
  const [packages, partners, knownIds] = await Promise.all([
    db.package.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, name: true } }),
    db.partner.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    recentRequestIds(),
  ])
  const extra = [f.package, f.partner, f.region, f.duplicate, f.decision, f.from, f.to].filter(Boolean).length
  const check = (name: 'region' | 'duplicate' | 'decision', label: string) => (
    <label className="flex min-h-12 items-center gap-2.5"><input type="checkbox" name={name} value="1" defaultChecked={!!f[name]} className="size-5 accent-navy" />{label}</label>
  )
  return (
    <StaffShell user={user} wide>
      <PageHead title="Заявки"><NewRequestWatcher knownIds={knownIds} /></PageHead>
      {/* The key rebuilds the uncontrolled fields when the filters change through a link. */}
      <form key={href(f)} action="/admin/requests" className="mb-5 mt-4">
        <Card className="space-y-2 sm:!p-5">
          {f.view === 'board' && <input type="hidden" name="view" value="board" />}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-start">
            <Field id="q" label="Търсене" >
              <span className="relative block"><Icon name="search" className="pointer-events-none absolute left-3.5 top-3.5 size-5 text-ink" /><input id="q" name="q" type="search" defaultValue={f.q} placeholder="Име, телефон, адрес или номер" className={cx(inputClass, "!pl-11")} /></span>
            </Field>
            <Field id="status" label="Състояние">
              <select id="status" name="status" defaultValue={f.status ?? ''} className={inputClass}>
                <option value="">Всички</option>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </Field>
            <Button type="submit" className="sm:mt-[1.9rem]">Покажи</Button>
          </div>
          <details open={extra > 0}>
            <summary className="flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Още филтри{extra ? ` (${extra})` : ''}</summary>
            <div className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field id="package" label="Пакет">
                <select id="package" name="package" defaultValue={f.package ?? ''} className={inputClass}>
                  <option value="">Всички</option>
                  {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value="none">Не е избран</option>
                </select>
              </Field>
              <Field id="partner" label="Партньор">
                <select id="partner" name="partner" defaultValue={f.partner ?? ''} className={inputClass}>
                  <option value="">Всички</option>
                  <option value="any">С партньор</option>
                  <option value="none">Без партньор</option>
                  {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field id="from" label="Подадени от"><input id="from" name="from" type="date" defaultValue={f.from} className={inputClass} /></Field>
              <Field id="to" label="Подадени до"><input id="to" name="to" type="date" defaultValue={f.to} className={inputClass} /></Field>
            </div>
            <div className="flex flex-wrap gap-x-6">
              {check('region', 'Извън района')}{check('duplicate', 'Възможен дубликат')}{check('decision', 'За решение')}
            </div>
          </details>
          {(extra > 0 || f.q || f.status) && <Link href={href({ view: f.view, q: '', page: 1 })} className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Изчисти филтрите</Link>}
        </Card>
      </form>
      <Segmented label="Изглед" current="true" className="mb-4" items={(['table', 'board'] as const).map((view) => ({ href: href(f, { view }), label: view === 'table' ? 'Таблица' : 'Табло', on: f.view === view }))} />
      {f.view === 'board' ? <Board f={f} /> : <Table f={f} />}
    </StaffShell>
  )
}

async function Board({ f }: { f: Filters }) {
  const columns = await boardRequests(f)
  return (
    <>
      {!f.status && <p className="mb-3 text-sm">Приключените и отказаните са в таблицата.</p>}
      <div className="flex gap-4 overflow-x-auto pb-4" tabIndex={0} role="region" aria-label="Табло по състояния">
        {columns.map((c) => (
          <section key={c.status} aria-labelledby={`col-${c.status}`} className="w-80 shrink-0 space-y-3 rounded-card bg-[#e8e6e1] p-3">
            <h2 id={`col-${c.status}`} className="flex items-center justify-between px-1 text-lg">{STATUS_LABEL[c.status]} <span className="rounded-full bg-white px-2.5 text-base">{c.total}</span></h2>
            {c.rows.map((r) => <RequestCard key={r.id} r={r} hideStatus extra={visitLine(r)} />)}
            {c.total === 0 && <p className="text-sm">Няма заявки.</p>}
            {c.rows.length < c.total && <Link href={href(f, { view: 'table', status: c.status })} className={buttonClass('secondary', 'w-full')}>Виж всички {c.total}</Link>}
          </section>
        ))}
      </div>
    </>
  )
}
const visitLine = (r: RequestRow) => r.appointments[0] && `Оглед: ${formatDateTime(r.appointments[0].startsAt)}, ${r.appointments[0].engineer.name}`

async function Table({ f }: { f: Filters }) {
  const { rows, total, page, pages } = await listRequests(f)
  if (!total) return <Empty icon="search">Няма заявки, които отговарят на търсенето.</Empty>
  const th = 'px-4 py-3 text-left font-semibold text-navy'
  const td = 'px-4 py-3 align-top'
  return (
    <>
      <p className="mb-3">Намерени: {total}</p>
      <ul className="grid gap-3 md:grid-cols-2 xl:hidden">{rows.map((r) => <li key={r.id}><RequestCard r={r} extra={visitLine(r)} /></li>)}</ul>
      <div className="hidden overflow-x-auto rounded-card border border-line bg-white shadow-card xl:block">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-warm">
            <tr><th className={th}>Заявка</th><th className={th}>Клиент</th><th className={th}>Имот</th><th className={th}>Пакет и цена</th><th className={th}>Състояние</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-warm">
                <td className={cx(td, 'whitespace-nowrap')}>
                  <Link href={`/admin/requests/${r.id}`} className="-my-2 inline-flex min-h-12 items-center text-base font-bold text-navy underline-offset-4 hover:underline">{r.number}</Link>
                  <div>{formatDateTime(r.createdAt)}</div>
                </td>
                <td className={cx(td, 'max-w-60 [overflow-wrap:anywhere]')}>
                  <div className="font-semibold text-navy">{r.client.name}</div>
                  <PhoneLink phone={r.client.phone} className="-my-1" />
                  {r.partner && <div>Партньор: {r.partner.name}</div>}
                </td>
                <td className={cx(td, 'max-w-80 [overflow-wrap:anywhere]')}><div>{propertyLine(r.property)}</div><div>{placeLine(r.property)}</div></td>
                <td className={cx(td, 'whitespace-nowrap')}><div>{r.package?.name ?? 'Не е избран'}</div><div className="font-semibold text-navy">{priceText(r.grossCents)}</div></td>
                <td className={cx(td, 'space-y-1.5')}><StatusBadge status={r.status} />{r.appointments[0] && <div>{visitLine(r)}</div>}<Flags r={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav aria-label="Страници" className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? <ButtonLink variant="secondary" href={href(f, { page: page - 1 })}>Назад</ButtonLink> : <span />}
          <span>Страница {page} от {pages}</span>
          {page < pages ? <ButtonLink variant="secondary" href={href(f, { page: page + 1 })}>Напред</ButtonLink> : <span />}
        </nav>
      )}
    </>
  )
}
