import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReportView } from '@/components/report/report-view'
import { Icon } from '@/components/icons'
import { buttonClass } from '@/components/ui'
import { formatDate } from '@/domain/time'
import { AppError } from '@/server/errors'
import { enforceIp } from '@/server/rate-limit'
import { listShares, openReportLink } from '@/server/report/links'
import { Share } from './share'

export const metadata: Metadata = { title: 'Доклад от технически оглед', robots: { index: false, follow: false, nocache: true }, referrer: 'no-referrer' }
export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  await enforceIp('report-page', 60, 300).catch((e) => { if (e instanceof AppError) notFound(); throw e })
  const link = await openReportLink(token)
  if (!link) notFound()
  // Only the client may see or make share links; a shared page does not even mention them.
  const shares = link.kind === 'client' ? await listShares(link.reportId) : null
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <ReportView
        report={link.version.snapshot}
        photoUrl={(p) => `/r/${token}/photo/${p.id}`}
        actions={
          <div className="space-y-4 print:hidden">
            <a href={`/r/${token}/pdf`} className={buttonClass('primary', 'w-full sm:w-auto')}><Icon name="report" />Свали PDF</a>
            {shares && <Share token={token} shares={shares.map((s) => ({ id: s.id, label: s.label, created: formatDate(s.createdAt), opened: s.openedAt ? formatDate(s.openedAt) : null, expires: s.expiresAt ? formatDate(s.expiresAt) : null }))} />}
          </div>
        }
      />
    </main>
  )
}
