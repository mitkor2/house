import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReportView } from '@/components/report/report-view'
import { Icon } from '@/components/icons'
import { buttonClass } from '@/components/ui'
import { clientReport } from '@/server/pages/reports'
import { Share } from './share'

export const metadata: Metadata = { title: 'Доклад от технически оглед', robots: { index: false, follow: false, nocache: true }, referrer: 'no-referrer' }
export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const page = await clientReport(token)
  if (!page) notFound()
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <ReportView
        report={page.report}
        photoUrl={(p) => `/r/${token}/photo/${p.id}`}
        actions={
          <div className="space-y-4 print:hidden">
            <a href={`/r/${token}/pdf`} className={buttonClass('primary', 'w-full sm:w-auto')}><Icon name="report" />Свали PDF</a>
            {page.shares && <Share token={token} shares={page.shares} />}
          </div>
        }
      />
    </main>
  )
}
