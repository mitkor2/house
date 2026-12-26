import type { Metadata } from 'next'
import Link from 'next/link'
import { StaffShell } from '@/components/staff-shell'
import { Badge, Empty, PageHead, SeverityBadge, StatusBadge } from '@/components/ui'
import { PROPERTY_LABEL } from '@/domain/labels'
import { formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { reviewQueue } from '@/server/review'

export const metadata: Metadata = { title: 'За проверка' }

export default async function Page() {
  const user = await requirePage('reviewer')
  const [queue, done] = await Promise.all([reviewQueue(user, ['submitted', 'in_review']), reviewQueue(user, ['approved', 'sent', 'closed'], 20)])
  const now = new Date()
  return (
    <StaffShell user={user}>
      <div className="space-y-8">
        <PageHead title="За проверка" sub="Огледите, които сте направили Вие, не са в списъка. Проверява ги друг човек." />
        {queue.length ? <List rows={queue} now={now} /> : <Empty>Няма огледи, които чакат проверка.</Empty>}
        {done.length > 0 && <section className="space-y-3"><h2 className="text-xl">Одобрени наскоро</h2><List rows={done} /></section>}
      </div>
    </StaffShell>
  )
}
function List({ rows, now }: { rows: Awaited<ReturnType<typeof reviewQueue>>; now?: Date }) {
  return (
    <ul className="space-y-3">
      {rows.map(({ id, request: r, ...i }) => {
        const count = (s: string) => i.findings.filter((f) => f.severity === s).length
        const late = now && i.report?.dueAt && i.report.dueAt < now
        return (
          <li key={id}>
            <Link href={`/review/${id}`} className="block rounded-card border border-line bg-white shadow-card p-4 transition-shadow duration-150 hover:shadow-lift">
              <span className="flex flex-wrap items-center gap-2"><b className="text-lg text-navy">{r.number}</b><StatusBadge status={r.status} />{late && <Badge tone="red">Просрочен</Badge>}</span>
              <span className="mt-1 block">{[PROPERTY_LABEL[r.property.type], r.property.city, r.property.district].filter(Boolean).join(', ')}</span>
              <span className="block text-sm">Инженер: {i.engineer.name}.{i.reviewer && ` Проверяващ: ${i.reviewer.name}.`}{now && i.report?.dueAt && ` Срок: ${formatDateTime(i.report.dueAt)}.`}</span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-sm"><SeverityBadge severity="red" /> {count('red')} <SeverityBadge severity="yellow" /> {count('yellow')}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
