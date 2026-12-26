import type { Metadata } from 'next'
import Link from 'next/link'
import { DateTime } from 'luxon'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Button, Card, cx, Field, inputClass, Notice } from '@/components/ui'
import { formatDate, sofiaDay, sofiaToday, toSofia, ZONE } from '@/domain/time'
import { formatEuro } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { moneyStats, stats, type Spread } from '@/server/stats'

export const metadata: Metadata = { title: 'Отчет' }
const day = z.iso.date().optional().catch(undefined)
const query = z.object({ from: day, to: day })

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePage('admin')
  const q = query.parse(await searchParams)
  const today = sofiaToday()
  const now = DateTime.fromISO(today, { zone: ZONE })
  let from = q.from ?? now.startOf('month').toISODate()!
  let to = q.to ?? today
  if (from > to) [from, to] = [to, from]
  const start = sofiaDay(from).start, end = sofiaDay(to).end
  const [s, money] = await Promise.all([stats(start, end), moneyStats(start, end, user)])
  const presets = [
    ['Този месец', now.startOf('month'), now], ['Миналия месец', now.minus({ months: 1 }).startOf('month'), now.minus({ months: 1 }).endOf('month')],
    ['Последните 90 дни', now.minus({ days: 89 }), now], ['Тази година', now.startOf('year'), now],
  ] as [string, DateTime, DateTime][]
  const buckets = byTime(s.createdAt, from, to)
  const share = (n: number) => (s.requests ? `${Math.round((n / s.requests) * 100)}%` : '0%')

  return (
    <StaffShell user={user} wide>
      <div className="space-y-8">
        <div className="space-y-4">
          <h1 className="text-2xl sm:text-3xl">Отчет</h1>
          <nav aria-label="Период" className="flex flex-wrap gap-2">
            {presets.map(([label, a, b]) => {
              const on = a.toISODate() === from && b.toISODate() === to
              return <Link key={label} href={`/admin/stats?from=${a.toISODate()}&to=${b.toISODate()}`} aria-current={on ? 'true' : undefined} className={cx('inline-flex min-h-12 items-center rounded-md border px-4 font-semibold', on ? 'border-navy bg-navy text-white' : 'border-[#8a93a0] bg-white text-navy hover:bg-warm')}>{label}</Link>
            })}
          </nav>
          <form className="grid gap-3 sm:flex sm:items-end">
            <Field id="from" label="От"><input key={from} id="from" name="from" type="date" defaultValue={from} className={inputClass} /></Field>
            <Field id="to" label="До"><input key={to} id="to" name="to" type="date" defaultValue={to} className={inputClass} /></Field>
            <Button type="submit" variant="secondary" className="mb-1.5">Покажи</Button>
          </form>
          <p>Числата са за заявките, подадени от {formatDate(start)} до {formatDate(sofiaDay(to).start)}, и докъде са стигнали досега.</p>
        </div>

        {s.requests === 0 ? <Notice>Няма заявки за този период.</Notice> : (
          <>
            <section aria-labelledby="funnel" className="space-y-4">
              <h2 id="funnel" className="text-xl">От заявка до доклад</h2>
              <BarTable caption="От заявка до доклад" head={['Стъпка', 'Брой', 'Дял']} max={s.requests} rows={[
                { label: 'Подадени заявки', n: s.requests, extra: [share(s.requests)] }, { label: 'Потвърден час', n: s.scheduled, extra: [share(s.scheduled)] },
                { label: 'Направен оглед', n: s.visits, extra: [share(s.visits)] }, { label: 'Изпратен доклад', n: s.reports, extra: [share(s.reports)] },
              ]} />
              <p>Отказани: {s.cancelled}. Още без обаждане: {s.notCalled}.</p>
            </section>
            <section aria-labelledby="speed" className="space-y-4">
              <h2 id="speed" className="text-xl">Скорост</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Time title="До първото обаждане" s={s.firstCall} none="Още няма записани обаждания." />
                <Time title="От оглед до изпратен доклад" s={s.toReport} none="Още няма изпратени доклади." />
              </div>
            </section>
            <section aria-labelledby="time" className="space-y-4">
              <h2 id="time" className="text-xl">Заявки по {buckets.unit}</h2>
              <BarTable caption={`Заявки по ${buckets.unit}`} head={['Период', 'Заявки']} max={Math.max(...buckets.rows.map((r) => r.n))} rows={buckets.rows} />
            </section>
            <section aria-labelledby="sources" className="space-y-4">
              <h2 id="sources" className="text-xl">Източници</h2>
              <BarTable caption="Заявки и огледи по източник" head={['Източник', 'Заявки', 'Огледи']} max={s.sources[0]!.requests} rows={s.sources.map((r) => ({ label: r.label, n: r.requests, extra: [String(r.visits)] }))} />
            </section>
            <section aria-labelledby="money" className="space-y-4">
              <h2 id="money" className="text-xl">Приходи и възнаграждения</h2>
              <p>Вътрешни суми, видими само за админ. Броят се заявките с направен оглед: {money.visits}.</p>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {([['Приходи без ДДС', money.netCents, `${formatEuro(money.grossCents)} с ДДС`], ['Възнаграждения', money.feeCents, null], ['Партньорски отстъпки', money.discountCents, null], ['Остава без ДДС', money.remainderCents, 'приходи минус възнаграждения и отстъпки']] as const).map(([label, cents, hint]) => (
                  <Card key={label}><dt>{label}</dt><dd><strong className="text-2xl text-navy">{formatEuro(cents)}</strong>{hint && <span className="block text-sm">{hint}</span>}</dd></Card>
                ))}
              </dl>
              {(money.withoutPrice > 0 || money.withoutFee > 0) && <Notice tone="warn">Сумите не са пълни. {money.withoutPrice > 0 && `Огледи без цена: ${money.withoutPrice}. `}{money.withoutFee > 0 && `Огледи без възнаграждение: ${money.withoutFee}.`}</Notice>}
              {money.engineers.length > 0 && (
                <div className="overflow-x-auto rounded-card border border-line bg-white">
                  <table className="w-full text-left">
                    <caption className="sr-only">Огледи и възнаграждения по инженер</caption>
                    <thead className="text-navy"><tr className="border-b border-line"><th scope="col" className="p-3">Инженер</th><th scope="col" className="p-3 text-right">Огледи</th><th scope="col" className="p-3 text-right">Възнаграждение</th></tr></thead>
                    <tbody>{money.engineers.map((e, i) => <tr key={i} className="border-b border-line last:border-0"><th scope="row" className="p-3 font-normal">{e.name}</th><td className="p-3 text-right">{e.visits}</td><td className="p-3 text-right">{e.withoutFee === e.visits ? 'не е въведено' : formatEuro(e.feeCents)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </StaffShell>
  )
}

/** A real table: the bar is decoration, every value is printed. */
function BarTable({ caption, head, rows, max }: { caption: string; head: string[]; rows: { label: string; n: number; extra?: string[] }[]; max: number }) {
  return (
    <div className="rounded-card border border-line bg-white">
      <table className="w-full table-fixed text-left">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-navy">
          <tr className="border-b border-line">
            <th scope="col" className="w-2/5 p-3 sm:w-1/4">{head[0]}</th>
            <th aria-hidden className="hidden sm:table-cell" />
            {head.slice(1).map((h) => <th key={h} scope="col" className="p-3 text-right sm:w-28">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-line last:border-0">
              <th scope="row" className="break-words p-3 font-normal">{r.label}</th>
              <td aria-hidden className="hidden py-3 sm:table-cell"><div className="h-4 rounded-r bg-navy" style={{ width: `${max ? (r.n / max) * 100 : 0}%` }} /></td>
              <td className="p-3 text-right font-bold tabular-nums text-navy">{r.n}</td>
              {r.extra?.map((x, i) => <td key={i} className="p-3 text-right tabular-nums">{x}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function duration(min: number) {
  if (min < 60) return `${min} мин`
  const join = (a: number, x: string, b: number, y: string) => (b ? `${a} ${x} ${b} ${y}` : `${a} ${x}`)
  if (min < 48 * 60) return join(Math.floor(min / 60), 'ч', min % 60, 'мин')
  return join(Math.floor(min / 1440), min < 2880 ? 'ден' : 'дни', Math.floor((min % 1440) / 60), 'ч')
}
function Time({ title, s, none }: { title: string; s: Spread; none: string }) {
  return (
    <Card>
      <h3>{title}</h3>
      {s ? <><p className="mt-1 text-2xl font-bold text-navy">{duration(s.medianMin)}</p><p className="text-sm">Половината са по-бързи от това. Средно: {duration(s.averageMin)}. Брой: {s.count}.</p></> : <p className="mt-1">{none}</p>}
    </Card>
  )
}
/** Days for two weeks, weeks for a quarter, months beyond that. Empty periods are kept. */
function byTime(dates: Date[], from: string, to: string) {
  const a = DateTime.fromISO(from, { zone: ZONE }).setLocale('bg'), b = DateTime.fromISO(to, { zone: ZONE })
  const span = b.diff(a, 'days').days
  const unit = span <= 14 ? 'day' : span <= 100 ? 'week' : 'month'
  const counts = new Map<string, number>()
  for (const d of dates) {
    const k = toSofia(d).startOf(unit).toISODate()!
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const rows: { label: string; n: number }[] = []
  // A five-year range still prints at most 60 rows; anything longer keeps only months with requests.
  for (let x = a.startOf(unit); x <= b; x = x.plus({ [`${unit}s`]: 1 })) {
    const n = counts.get(x.toISODate()!) ?? 0
    if (rows.length > 60 && !n) continue
    rows.push({ label: unit === 'day' ? x.toFormat('ccc, d.MM') : unit === 'week' ? `${x.toFormat('d.MM')} до ${x.plus({ days: 6 }).toFormat('d.MM')}` : x.toFormat('LLLL yyyy'), n })
  }
  return { unit: { day: 'дни', week: 'седмици', month: 'месеци' }[unit], rows }
}
