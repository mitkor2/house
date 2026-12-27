import type { Metadata } from 'next'
import Link from 'next/link'
import { StaffShell } from '@/components/staff-shell'
import { Badge, cx, Empty, PageHead, Segmented, StatusBadge } from '@/components/ui'
import { REPORT_VIEWS, type ReportViewKey } from '@/domain/report/lists'
import { formatDate } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { listReports, reportCounts } from '@/server/report/admin'

export const metadata: Metadata = { title: 'Доклади' }

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const user = await requirePage('admin')
  const asked = (await searchParams).view
  const view: ReportViewKey = typeof asked === 'string' && Object.hasOwn(REPORT_VIEWS, asked) ? (asked as ReportViewKey) : 'review'
  const [rows, counts] = await Promise.all([listReports(view), reportCounts()])
  const late = rows.filter((r) => r.overdue).length
  return (
    <StaffShell user={user} wide>
      <PageHead title="Доклади" badge={late > 0 && <Badge tone="red">Просрочени: {late}</Badge>} />
      <Segmented label="Състояние" className="mb-5 mt-4" items={(Object.keys(REPORT_VIEWS) as ReportViewKey[]).map((k) => ({ href: `/admin/reports?view=${k}`, label: `${REPORT_VIEWS[k].label} (${counts[k]})`, on: k === view }))} />
      {rows.length === 0 && <Empty>Няма доклади в този списък.</Empty>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.inspectionId}>
            <Link href={view === 'review' ? `/review/${r.inspectionId}` : `/admin/reports/${r.inspectionId}`} className={cx('block rounded-card border bg-white p-4 shadow-card transition-shadow duration-150 hover:shadow-lift xl:grid xl:grid-cols-[13rem_1fr_15rem_15rem] xl:items-center xl:gap-4', r.overdue ? 'border-sev-red' : 'border-line')}>
              <span className="block text-lg font-bold text-navy">{r.number}{r.version && r.version > 1 ? ` v${r.version}` : ''}</span>
              <span className="block min-w-0 break-words">{r.place}</span>
              <span className="block text-sm">Инженер: {r.engineer}{r.reviewer && <><br />Преглежда: {r.reviewer}</>}</span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-sm xl:mt-0">
                <StatusBadge status={r.status} />
                {r.overdue && <Badge tone="red">Просрочен</Badge>}
                {view === 'sent' ? r.sentAt && <span>Изпратен {formatDate(r.sentAt)}</span> : r.due && <span>Срок {formatDate(r.due)}</span>}
                {view === 'approved' && !r.pdfReady && <span>PDF се прави</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </StaffShell>
  )
}
