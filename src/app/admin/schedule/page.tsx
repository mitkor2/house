import type { Metadata } from 'next'
import Link from 'next/link'
import { DateTime } from 'luxon'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Icon } from '@/components/icons'
import { Badge, Button, buttonClass, ButtonLink, Card, cx, Field, inputClass, PageHead, Segmented } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { formatTime, sofiaDay, sofiaToday, toSofia, ZONE } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { calendar, type Visit } from '@/server/scheduling/calendar'
import { getSetting } from '@/server/settings'

export const metadata: Metadata = { title: 'График' }
const query = z.object({ view: z.enum(['day', 'week']).catch('week'), date: z.iso.date().optional().catch(undefined), engineer: z.uuid().optional().catch(undefined) })

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePage('admin')
  const q = query.parse(await searchParams)
  const today = sofiaToday()
  const date = q.date ?? today
  const at = DateTime.fromISO(date, { zone: ZONE }).setLocale('bg')
  const first = q.view === 'week' ? at.startOf('week') : at
  const days = Array.from({ length: q.view === 'week' ? 7 : 1 }, (_, i) => first.plus({ days: i }))
  const iso = (d: DateTime) => d.toISODate()!
  const [{ visits, engineers, shown }, hours] = await Promise.all([
    calendar(sofiaDay(iso(days[0]!)).start, sofiaDay(iso(days.at(-1)!)).end, q.engineer), getSetting('workingHours'),
  ])
  const href = (o: { view?: string; date?: string }) => `/admin/schedule?${new URLSearchParams({ view: o.view ?? q.view, date: o.date ?? date, ...(q.engineer ? { engineer: q.engineer } : {}) })}`
  const step = { [q.view === 'week' ? 'weeks' : 'days']: 1 }
  const title = q.view === 'week' ? `${days[0]!.toFormat('d MMMM')} до ${days[6]!.toFormat('d MMMM yyyy')}` : at.toFormat('cccc, d MMMM yyyy')
  const on = (d: DateTime, list = visits) => list.filter((v) => sofiaToday(v.startsAt) === iso(d))

  return (
    <StaffShell user={user} wide>
      <div className="space-y-6">
        <PageHead title="График" sub={title}>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link href={href({ date: iso(at.minus(step)) })} aria-label={q.view === 'week' ? 'Предишна седмица' : 'Предишен ден'} className={buttonClass('secondary', 'px-4')}><Icon name="back" /></Link>
            <ButtonLink variant="secondary" href={href({ date: today })}>Днес</ButtonLink>
            <Link href={href({ date: iso(at.plus(step)) })} aria-label={q.view === 'week' ? 'Следваща седмица' : 'Следващ ден'} className={buttonClass('secondary', 'px-4')}><Icon name="next" /></Link>
            <Segmented label="Изглед" items={(['day', 'week'] as const).map((v) => ({ href: href({ view: v }), label: v === 'day' ? 'Ден' : 'Седмица', on: v === q.view }))} />
          </div>
        </PageHead>
        <form className="grid grid-cols-2 items-end gap-3 sm:flex">
          <input type="hidden" name="view" value={q.view} />
          <Field id="date" label="Дата"><input key={date} id="date" name="date" type="date" defaultValue={date} className={inputClass} /></Field>
          <Field id="engineer" label="Инженер">
            <select key={q.engineer ?? ''} id="engineer" name="engineer" defaultValue={q.engineer ?? ''} className={inputClass}>
              <option value="">Всички</option>
              {engineers.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </Field>
          <Button type="submit" variant="secondary" className="col-span-2 sm:mb-1.5">Покажи</Button>
        </form>

        {shown.length === 0 && <p>Още няма инженери. Добавете ги в „Настройки“.</p>}
        {q.view === 'day' ? (
          <DayView visits={visits} engineers={shown} day={at} from={hours.from} to={hours.to} />
        ) : (
          <>
            {/* Phone: one list, day after day */}
            <div className="divide-y divide-line lg:hidden">
              {days.map((d) => (
                <section key={iso(d)} className={on(d).length ? 'pb-4' : 'flex items-center justify-between gap-3'} aria-label={d.toFormat('cccc, d MMMM')}>
                  <h2 className="text-lg"><Link href={href({ view: 'day', date: iso(d) })} className="inline-block py-3 first-letter:uppercase underline-offset-4 hover:underline">{d.toFormat('cccc, d MMMM')}</Link>{iso(d) === today && <Badge className="ml-2">днес</Badge>}</h2>
                  {on(d).length ? <ul className="space-y-2">{on(d).map((v) => <li key={v.id}><VisitCard v={v} engineer={engineers.find((e) => e.id === v.engineerId)?.name} /></li>)}</ul>
                    : <p className="text-sm">{hours.days.includes(d.weekday) ? 'Няма огледи.' : 'Почивен ден.'}</p>}
                </section>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-card border border-line bg-white shadow-card lg:block">
              <table className="w-full table-fixed border-collapse bg-white">
                <caption className="sr-only">Огледи по инженери и дни</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-32 border-b border-line bg-warm p-3 text-left text-navy">Инженер</th>
                    {days.map((d) => (
                      <th key={iso(d)} scope="col" className={cx('border-b border-l border-line p-3 text-left text-navy', iso(d) === today ? 'bg-navy text-white' : 'bg-warm')}>
                        <Link href={href({ view: 'day', date: iso(d) })} className="-my-3 inline-block py-3 underline-offset-4 hover:underline">{d.toFormat('ccc, d.MM')}</Link>
                        {iso(d) === today && <span className="block text-sm font-normal">днес</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id}>
                      <th scope="row" className="border-t border-line p-3 text-left align-top text-navy">{e.name}</th>
                      {days.map((d) => (
                        <td key={iso(d)} className={cx('h-28 border-l border-t border-line p-1.5 align-top', iso(d) === today && 'bg-warm', !hours.days.includes(d.weekday) && 'bg-page')}>
                          <ul className="space-y-1.5">{on(d).filter((v) => v.engineerId === e.id).map((v) => <li key={v.id}><VisitCard v={v} compact /></li>)}</ul>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </StaffShell>
  )
}

function VisitCard({ v, engineer, compact }: { v: Visit; engineer?: string; compact?: boolean }) {
  return (
    <Link href={`/admin/requests/${v.requestId}`} className={cx('block rounded-lg border-l-4 border-navy bg-blue-soft text-ink transition-colors duration-150 hover:bg-[#d8e3ef]', compact ? 'p-2 text-sm' : 'p-3')}>
      <span className="block font-bold text-navy">{formatTime(v.startsAt)} до {formatTime(v.endsAt)}</span>
      {engineer && <span className="block text-navy">{engineer}</span>}
      <span className="block break-words">{v.address}</span>
      <span className="block break-words text-sm">{v.number}, {STATUS_LABEL[v.status].toLowerCase()}</span>
    </Link>
  )
}

const minuteOf = (d: Date) => { const s = toSofia(d); return s.hour * 60 + s.minute }
const parse = (t: string) => { const [h, m] = t.split(':').map(Number); return h! * 60 + (m || 0) }

function DayView({ visits, engineers, day, from, to }: { visits: Visit[]; engineers: { id: string; name: string }[]; day: DateTime; from: string; to: string }) {
  const start = Math.floor(Math.min(parse(from), ...visits.map((v) => minuteOf(v.startsAt))) / 60) * 60
  const lastEnd = (v: Visit) => minuteOf(v.startsAt) + (v.blockedUntil.getTime() - v.startsAt.getTime()) / 60_000
  const end = Math.min(1440, Math.ceil(Math.max(parse(to), ...visits.map(lastEnd)) / 60) * 60)
  const pct = (m: number) => `${((m - start) / (end - start)) * 100}%`
  const ticks = Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start + i * 60)
  return (
    <div className="space-y-4">
      {engineers.map((e) => {
        const list = visits.filter((v) => v.engineerId === e.id)
        return (
          <Card key={e.id} className="space-y-3">
            <h2 className="text-lg">{e.name}</h2>
            {/* The bar repeats the list below, so it is hidden from screen readers. */}
            <div aria-hidden className="relative hidden h-24 sm:block">
              {ticks.map((t) => (
                <div key={t} className="absolute inset-y-0 border-l border-line" style={{ left: pct(t) }}>
                  <span className={cx('absolute top-0 text-xs', t === end ? 'right-1' : 'left-1')}>{t / 60}</span>
                </div>
              ))}
              {list.map((v) => {
                const s = minuteOf(v.startsAt), len = (v.endsAt.getTime() - v.startsAt.getTime()) / 60_000
                return (
                  <div key={v.id}>
                    <div className="absolute bottom-1 top-6 bg-warm-2" style={{ left: pct(s + len), width: `calc(${pct(Math.min(end, lastEnd(v)))} - ${pct(s + len)})` }} />
                    <div className="absolute bottom-1 top-6 overflow-hidden rounded bg-navy px-2 py-1 text-sm leading-tight text-white" style={{ left: pct(s), width: `calc(${pct(s + len)} - ${pct(s)})` }}>
                      <span className="block truncate font-bold">{formatTime(v.startsAt)}</span>
                      <span className="block truncate">{v.address}</span>
                    </div>
                  </div>
                )
              })}
            </div>
            {list.length ? (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((v) => (
                  <li key={v.id}><VisitCard v={v} /><p className="mt-1 text-sm">С път до {formatTime(v.blockedUntil)}. {v.client}{v.packageName ? `, ${v.packageName}` : ''}.</p></li>
                ))}
              </ul>
            ) : <p>Няма огледи на {day.toFormat('d MMMM')}.</p>}
          </Card>
        )
      })}
    </div>
  )
}
