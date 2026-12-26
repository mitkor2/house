import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonClass } from '@/components/ui'
import { StaffShell } from '@/components/staff-shell'
import { CALL_OUTCOME_LABEL } from '@/domain/labels'
import { formatDate, formatDateTime, formatTime, sofiaDay, sofiaToday, toSofia } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { recentRequestIds } from '@/server/requests/list'
import { loadToday, reportDue, type TodayRow } from '@/server/requests/today'
import { placeLine, RequestCard } from './requests/ui'
import { NewRequestWatcher } from './requests/watcher'

export const metadata: Metadata = { title: 'Днес' }

function Section({ id, title, total, shown, empty, children }: { id: string; title: string; total: number; shown: number; empty: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-4 space-y-3">
      <h2 id={id} className="text-xl">{title} <span className="text-sand-dark">{total}</span></h2>
      {total === 0 ? <p>{empty}</p> : children}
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
  const summary: [string, string, number][] = [
    ['fresh', 'Нови', t.fresh.total], ['calls', 'Обаждания', t.calls.total], ['visits', 'Огледи днес', t.visits.length],
    ['reviews', 'За проверка', t.reviews.total], ['overdue', 'Просрочени', t.overdue.total], ['decisions', 'За решение', t.decisions.total],
  ]
  return (
    <StaffShell user={user} wide>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="text-2xl sm:text-3xl">Днес</h1>
          <p className="first-letter:uppercase">{toSofia(now).toFormat('cccc, d LLLL yyyy')}</p>
        </div>
        <NewRequestWatcher knownIds={knownIds} />
      </div>
      <nav aria-label="Раздели на деня" className="mb-8 grid grid-cols-3 gap-px overflow-hidden rounded-card border border-line bg-line lg:grid-cols-6">
        {summary.map(([id, label, n]) => (
          <a key={id} href={`#${id}`} className="bg-white px-3 py-3 hover:bg-warm sm:px-4">
            <span className={`block text-2xl font-bold ${n && (id === 'overdue' || id === 'decisions') ? 'text-sev-red' : 'text-navy'}`}>{n}</span>
            <span className="text-sm">{label}</span>
          </a>
        ))}
      </nav>
      <div className="grid gap-x-8 gap-y-10 lg:grid-cols-2">
        <Section id="fresh" title="Нови заявки" total={t.fresh.total} shown={t.fresh.rows.length} empty="Няма нови заявки.">
          {t.fresh.rows.map((r) => <RequestCard key={r.id} r={r} hideStatus extra={callHint(r, now)} />)}
        </Section>
        <Section id="calls" title="Обаждания за правене" total={t.calls.total} shown={t.calls.rows.length} empty="Няма обаждания за днес.">
          {t.calls.rows.map((r) => <RequestCard key={r.id} r={r} extra={callHint(r, now)} />)}
        </Section>
        <Section id="visits" title="Огледи днес" total={t.visits.length} shown={t.visits.length} empty="Днес няма огледи.">
          {t.visits.map((v) => <RequestCard key={v.id} r={v.request} extra={`${formatTime(v.startsAt)} до ${formatTime(v.endsAt)}, ${v.engineer.name}`} />)}
        </Section>
        <Section id="reviews" title="Доклади за проверка" total={t.reviews.total} shown={t.reviews.rows.length} empty="Няма доклади за проверка.">
          {t.reviews.rows.map((r) => (
            <article key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-4">
              <div className="min-w-0">
                <Link href={`/admin/requests/${r.id}`} className="-my-2 inline-flex min-h-12 items-center font-bold text-navy underline-offset-4 hover:underline">{r.number}</Link>
                <p className="text-sm [overflow-wrap:anywhere]">{placeLine(r.property)}</p>
                {r.inspection?.submittedAt && <p className="text-sm">Предаден: {formatDateTime(r.inspection.submittedAt)}</p>}
              </div>
              {r.inspection && <Link href={`/review/${r.inspection.id}`} className={buttonClass('secondary')}>Прегледай</Link>}
            </article>
          ))}
        </Section>
        <Section id="overdue" title="Просрочени" total={t.overdue.total} shown={t.overdue.rows.length} empty="Няма просрочени доклади.">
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
        <Section id="decisions" title="За решение" total={t.decisions.total} shown={t.decisions.rows.length} empty="Няма заявки за решение.">
          {t.decisions.rows.map((r) => <RequestCard key={r.id} r={r} extra={callHint(r, now)} />)}
        </Section>
      </div>
    </StaffShell>
  )
}
