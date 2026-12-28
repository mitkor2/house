import type { Metadata } from 'next'
import Link from 'next/link'
import { StaffShell } from '@/components/staff-shell'
import { Badge, ButtonLink, cx, Empty, PageHead, Segmented, StatusBadge } from '@/components/ui'
import { REPORT_VIEWS, type ReportViewKey } from '@/domain/report/lists'
import { formatDate } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { listReports, reportCounts } from '@/server/report/admin'
import { Downloads } from './downloads'

export const metadata: Metadata = { title: 'Доклади' }

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const user = await requirePage('admin')
  const asked = (await searchParams).view
  const view: ReportViewKey = typeof asked === 'string' && Object.hasOwn(REPORT_VIEWS, asked) ? (asked as ReportViewKey) : 'review'
  const [rows, counts] = await Promise.all([listReports(view), reportCounts()])
  /** Until the approval there is a draft; after it, the newest approved version, unless it went away with the client's data. */
  const file = (r: (typeof rows)[number]) => {
    const base = `/admin/reports/${r.inspectionId}`
    if (view === 'drafts' || view === 'review') return { view: `${base}/preview`, download: `${base}/draft`, pdf: true }
    return r.version ? { view: `${base}/v/${r.version}`, download: `${base}/v/${r.version}`, pdf: r.pdfReady } : null
  }
  const late = rows.filter((r) => r.overdue).length
  return (
    <StaffShell user={user} wide>
      <PageHead title="Доклади" badge={late > 0 && <Badge tone="red">Просрочени: {late}</Badge>} />
      <Segmented label="Състояние" className="mb-5 mt-4" items={(Object.keys(REPORT_VIEWS) as ReportViewKey[]).map((k) => ({ href: `/admin/reports?view=${k}`, label: `${REPORT_VIEWS[k].label} (${counts[k]})`, on: k === view }))} />
      {rows.length === 0 && <Empty>Няма доклади в този списък.</Empty>}
      <ul className="space-y-3">
        {rows.map((r) => {
          const f = file(r)
          return (
          <li key={r.inspectionId} className={cx('rounded-card border bg-white shadow-card transition-shadow duration-150 hover:shadow-lift lg:flex lg:items-center', r.overdue ? 'border-sev-red' : 'border-line')}>
            <Link href={view === 'review' ? `/review/${r.inspectionId}` : `/admin/reports/${r.inspectionId}`} className="block rounded-card p-4 lg:min-w-0 lg:flex-1 2xl:grid 2xl:grid-cols-[11rem_1fr_13rem_12rem] 2xl:items-center 2xl:gap-4">
              <span className="block text-lg font-bold text-navy">{r.number}{r.version && r.version > 1 ? ` v${r.version}` : ''}</span>
              <span className="block min-w-0 break-words">{r.place}</span>
              <span className="block text-sm">Инженер: {r.engineer}{r.reviewer && <><br />Преглежда: {r.reviewer}</>}</span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-sm 2xl:mt-0">
                <StatusBadge status={r.status} />
                {r.overdue && <Badge tone="red">Просрочен</Badge>}
                {view === 'sent' ? r.sentAt && <span>Изпратен {formatDate(r.sentAt)}</span> : r.due && <span>Срок {formatDate(r.due)}</span>}
              </span>
            </Link>
            <div className="flex flex-wrap gap-3 px-4 pb-4 lg:flex-none lg:py-4 lg:pl-0">
              {f ? (
                <><ButtonLink variant="secondary" href={f.view} prefetch={false} aria-label={`Преглед на ${r.number}`}>Преглед</ButtonLink><Downloads href={f.download} pdf={f.pdf} of={r.number} /></>
              ) : <span className="text-sm">Няма запазен доклад</span>}
            </div>
          </li>
          )
        })}
      </ul>
    </StaffShell>
  )
}
