import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReportView } from '@/components/report/report-view'
import { StaffShell } from '@/components/staff-shell'
import { Notice } from '@/components/ui'
import { photosOf } from '@/domain/report/view'
import { requirePage } from '@/server/auth/session'
import { AppError } from '@/server/errors'
import { requireViewer } from '@/server/inspections/access'
import { loadDraft } from '@/server/report/snapshot'
import { storage } from '@/server/storage'

export const metadata: Metadata = { title: 'Чернова на доклад' }

/** What the client would get if the report were approved now. Staff only; there is no link that leads a client here. */
export default async function Page({ params }: { params: Promise<{ inspectionId: string }> }) {
  const user = await requirePage()
  const { inspectionId } = await params
  await requireViewer(inspectionId, user).catch((e) => { if (e instanceof AppError) notFound(); throw e })
  const draft = await loadDraft(inspectionId)
  const urls = new Map(await Promise.all(photosOf(draft).map(async (p) => [p.id, await storage().signedUrl(p.storageKey, { ttlSec: 1800 })] as const)))
  const missing = draft.findings.filter((f) => !f.recommendation).length
  return (
    <StaffShell user={user}>
      <div aria-hidden className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center overflow-hidden">
        <span className="-rotate-[32deg] text-[22vw] font-bold leading-none text-navy opacity-[0.07] lg:text-[12rem]">Чернова</span>
      </div>
      <div className="mb-5 space-y-3">
        <Notice tone="warn"><strong>Чернова.</strong> Не е одобрена и клиентът не я вижда.</Notice>
        {missing > 0 && <Notice tone="error">Констатации без препоръка: {missing}. Докладът не може да се одобри така.</Notice>}
      </div>
      <div className="rounded-card border border-line bg-white shadow-card p-4 sm:p-8"><ReportView report={draft} photoUrl={(p) => urls.get(p.id)!} /></div>
    </StaffShell>
  )
}
