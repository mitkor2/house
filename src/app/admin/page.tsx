import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon, type IconName } from '@/components/icons'
import { buttonClass, cx, Empty, PageHead } from '@/components/ui'
import { StaffShell } from '@/components/staff-shell'
import { CALL_OUTCOME_LABEL } from '@/domain/labels'
import { reportDue } from '@/domain/requests'
import { formatDate, formatDateTime, formatTime, sofiaDay, sofiaToday, toSofia } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { recentRequestIds } from '@/server/requests/list'
import { loadToday, type TodayRow } from '@/server/requests/today'
import { placeLine, RequestCard } from './requests/ui'
import { NewRequestWatcher } from './requests/watcher'

export const metadata: Metadata = { title: 'Днес' }

function Section({ id, icon, title, total, shown, empty, children }: { id: string; icon: IconName; title: string; total: number; shown: number; empty: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-4 min-w-0 space-y-3">
      <h2 id={id} className="flex items-center gap-2 text-xl"><Icon name={icon} className="size-6 text-sand-dark" />{title} <span className="rounded-full bg-white px-2.5 py-0.5 text-base ring-1 ring-line">{total}</span></h2>
      {total === 0 ? <Empty>{empty}</Empty> : children}
      {shown < total && <p className="text-sm">Показани са първите {shown}.</p>}
    </section>
  )
}

function callHint(r: TodayRow, now: Date) {
  if (r.callAt) {
    const time = r.callAt >= sofiaDay(sofiaToday(now)).start ? formatTime(r.callAt) : formatDateTime(r.callAt)
    return r.callAt <= now ? <span className="text-sev-red">Чака обаждане от {time}</span> : `Обещано обаждане в ${time}`
  }
  const last = r.calls[0]
  return last ? `Последно: ${CALL_OUTCOME_LABEL[last.outcome]}, ${formatDateTime(last.createdAt)}` : r.callTime && `Удобно за обаждане: ${r.callTime}`
}

export default async function Page() {
  const user = await requirePage('admin')
  const now = new Date()
  const [t, knownIds] = await Promise.all([loadToday(now), recentRequestIds()])
  const summary: [string, string, number, IconName][] = [
    ['fresh', 'Нови', t.fresh.total, 'inbox'], ['calls', 'Обаждания', t.calls.total, 'phone'], ['visits', 'Огледи днес', t.visits.length, 'calendar'],
    ['reviews', 'За проверка', t.reviews.total, 'shield'], ['overdue', 'Просрочени', t.overdue.total, 'alert'], ['decisions', 'За решение', t.decisions.total, 'question'],
  ]
  return (
    <StaffShell user={user} wide>
      <PageHead title="Днес" sub={toSofia(now).toFormat('cccc, d LLLL yyyy')}><NewRequestWatcher knownIds={knownIds} /></PageHead>
      <nav aria-label="Раздели на деня" className="mb-8 mt-5 grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-6">
        {summary.map(([id, label, n, icon]) => {
          const urgent = n > 0 && (id === 'overdue' || id === 'decisions')
          return (
            <a key={id} href={`#${id}`} className={cx('rounded-card border bg-white p-3 shadow-card transition-shadow duration-150 hover:shadow-lift sm:p-4', urgent ? 'border-sev-red' : 'border-line')}>
              <span className={cx('flex items-center justify-between text-3xl font-bold tabular-nums', urgent ? 'text-sev-red' : 'text-navy')}>{n}<Icon name={icon} className={cx('size-6', urgent ? 'text-sev-red' : 'text-sand-dark')} /></span>
              <span className="text-sm">{label}</span>
            </a>
          )
        })}
      </nav>
      <div className="grid gap-x-6 gap-y-10 lg:grid-cols-2">
        <Section id="fresh" icon="inbox" title="Нови заявки" total={t.fresh.total} shown={t.fresh.rows.length} empty="Няма нови заявки.">
          {t.fresh.rows.map((r) => <RequestCard key={r.id} r={r} hideStatus extra={callHint(r, now)} />)}
        </Section>
        <Section id="calls" icon="phone" title="Обаждания за правене" total={t.calls.total} shown={t.calls.rows.length} empty="Няма обаждания за днес.">
          {t.calls.rows.map((r) => <RequestCard key={r.id} r={r} extra={callHint(r, now)} />)}
        </Section>
        <Section id="visits" icon="calendar" title="Огледи днес" total={t.visits.length} shown={t.visits.length} empty="Днес няма огледи.">
          {t.visits.map((v) => <RequestCard key={v.id} r={v.request} extra={`${formatTime(v.startsAt)} до ${formatTime(v.endsAt)}, ${v.engineer.name}`} />)}
        </Section>
        <Section id="reviews" icon="shield" title="Доклади за проверка" total={t.reviews.total} shown={t.reviews.rows.length} empty="Няма доклади за проверка.">
          {t.reviews.rows.map((r) => (
            <article key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-4 shadow-card">
              <div className="min-w-0">
                <Link href={`/admin/requests/${r.id}`} className="-my-2 inline-flex min-h-12 items-center font-bold text-navy underline-offset-4 hover:underline">{r.number}</Link>
                <p className="text-sm [overflow-wrap:anywhere]">{placeLine(r.property)}</p>
                {r.inspection?.submittedAt && <p className="text-sm">Предаден: {formatDateTime(r.inspection.submittedAt)}</p>}
              </div>
              {r.inspection && <Link href={`/review/${r.inspection.id}`} className={buttonClass('secondary')}>Прегледай</Link>}
            </article>
          ))}
        </Section>
        <Section id="overdue" icon="alert" title="Просрочени" total={t.overdue.total} shown={t.overdue.rows.length} empty="Няма просрочени доклади.">
          {t.overdue.rows.map((r) => {
            const due = reportDue(r)
            return (
              <RequestCard
                key={r.id} r={r}
                extra={<span className="text-sev-red">{r.status === 'scheduled' ? 'Огледът не е започнат. ' : ''}{due && `Докладът трябваше да е готов ${r.inspection?.report?.dueAt ? `до ${formatDateTime(due)}` : `на ${formatDate(new Date(due.getTime() - 1))}`}`}</span>}
              />
            )
          })}
        </Section>
        <Section id="decisions" icon="question" title="За решение" total={t.decisions.total} shown={t.decisions.rows.length} empty="Няма заявки за решение.">
          {t.decisions.rows.map((r) => <RequestCard key={r.id} r={r} extra={callHint(r, now)} />)}
        </Section>
      </div>
    </StaffShell>
  )
}
