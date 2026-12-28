import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReportView } from '@/components/report/report-view'
import { StaffShell } from '@/components/staff-shell'
import { BackLink, Notice } from '@/components/ui'
import { requirePage } from '@/server/auth/session'
import { versionPage } from '@/server/pages/reports'
import { Downloads } from '../../../downloads'

export const metadata: Metadata = { title: 'Одобрен доклад' }

/** One approved version, exactly as it was frozen. */
export default async function Page({ params }: { params: Promise<{ inspectionId: string; version: string }> }) {
  const user = await requirePage('admin')
  const { inspectionId, version } = await params
  const v = await versionPage(inspectionId, version)
  if (!v) notFound()
  const base = `/admin/reports/${inspectionId}`
  return (
    <StaffShell user={user}>
      <BackLink href={base}>Към доклада</BackLink>
      <div className="mb-5 space-y-4">
        <Notice><strong>Одобрена версия {v.report.version}.</strong> Показана е така, както е одобрена.</Notice>
        <div className="flex flex-wrap gap-3"><Downloads href={`${base}/v/${v.report.version}`} pdf={v.pdfReady} word /></div>
      </div>
      <div className="rounded-card border border-line bg-white p-4 shadow-card sm:p-8"><ReportView report={v.report} photoUrl={(p) => v.urls[p.id]!} /></div>
    </StaffShell>
  )
}
