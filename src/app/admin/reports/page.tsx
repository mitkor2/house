import type { Metadata } from 'next'
import Link from 'next/link'
import { StaffShell } from '@/components/staff-shell'
import { Badge, Card, cx } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { formatDate } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { listReports, REPORT_VIEWS, reportCounts, type ReportViewKey } from '@/server/report/admin'

export const metadata: Metadata = { title: 'Доклади' }

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const user = await requirePage('admin')
  const asked = (await searchParams).view
  const view: ReportViewKey = typeof asked === 'string' && Object.hasOwn(REPORT_VIEWS, asked) ? (asked as ReportViewKey) : 'review'
  const [rows, counts] = await Promise.all([listReports(view), reportCounts()])
  const late = rows.filter((r) => r.overdue).length
  return (
    <StaffShell user={user} wide>
      <h1 className="mb-4 text-2xl sm:text-3xl">Доклади</h1>
      <nav aria-label="Състояние" className="mb-5 flex flex-wrap gap-2">
        {(Object.keys(REPORT_VIEWS) as ReportViewKey[]).map((k) => (
          <Link key={k} href={`/admin/reports?view=${k}`} aria-current={k === view ? 'page' : undefined} className={cx('inline-flex min-h-12 items-center rounded-md border px-4 font-semibold', k === view ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-warm-2')}>
            {REPORT_VIEWS[k].label} ({counts[k]})
          </Link>
        ))}
      </nav>
      {late > 0 && <p className="mb-3 font-semibold text-sev-red">Просрочени: {late}</p>}
      {rows.length === 0 && <Card>Няма доклади в този списък.</Card>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.inspectionId}>
            <Link href={`/admin/reports/${r.inspectionId}`} className={cx('block rounded-card border bg-white p-4 hover:bg-warm-2 lg:grid lg:grid-cols-[11rem_1fr_16rem_14rem] lg:items-center lg:gap-4', r.overdue ? 'border-l-4 border-sev-red' : 'border-line')}>
              <span className="block font-semibold text-navy">{r.number}{r.version && r.version > 1 ? ` v${r.version}` : ''}</span>
              <span className="block min-w-0 break-words">{r.place}</span>
              <span className="block text-sm">Инженер: {r.engineer}{r.reviewer && <><br />Проверяващ: {r.reviewer}</>}</span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-sm lg:mt-0">
                <Badge>{STATUS_LABEL[r.status]}</Badge>
                {r.overdue && <Badge className="!bg-sev-red !text-white">Просрочен</Badge>}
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
