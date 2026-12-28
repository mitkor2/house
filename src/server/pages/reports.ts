import 'server-only'
import { z } from 'zod'
import type { ReportSnapshot } from '@/domain/report/types'
import { photosOf } from '@/domain/report/view'
import { formatDate } from '@/domain/time'
import { AppError } from '../errors'
import { enforceIp } from '../rate-limit'
import { isDraft, reportDetail, storedVersion } from '../report/admin'
import { listShares, openReportLink } from '../report/links'
import { loadDraft } from '../report/snapshot'
import { storage } from '../storage'

/** The addresses in the store stay on the server; screens take their pictures from photoUrl. */
const withoutKeys = (s: ReportSnapshot): ReportSnapshot => JSON.parse(JSON.stringify(s, (k, v) => (k === 'storageKey' ? undefined : v)))
async function onScreen(s: ReportSnapshot) {
  const urls = Object.fromEntries(await Promise.all(photosOf(s).map(async (p) => [p.id, await storage().signedUrl(p.storageKey, { ttlSec: 1800 })] as const)))
  return { report: withoutKeys(s), urls }
}

/** /admin/reports/[inspectionId]; admin only. */
export async function reportPage(inspectionId: string) {
  const d = await reportDetail(inspectionId)
  if (!d) return null
  const { approver, report, ...rest } = d
  return { ...rest, report: report && { ...report, versions: report.versions.map(({ pdfKey, approvedById, ...v }) => ({ ...v, pdfReady: !!pdfKey, approvedBy: approver.get(approvedById) ?? null })) } }
}
/** What the client would get if the report were approved now. The caller has checked requireViewer(). */
export async function draftPage(inspectionId: string) {
  return { ...(await onScreen(await loadDraft(inspectionId))), canDownload: await isDraft(inspectionId) }
}
/** /admin/reports/[inspectionId]/v/[version]; admin only. */
export async function versionPage(inspectionId: string, version: string) {
  if (!z.uuid().safeParse(inspectionId).success || !/^\d{1,4}$/.test(version)) return null
  try {
    const v = await storedVersion(inspectionId, Number(version))
    return { ...(await onScreen(v.snapshot)), pdfReady: !!v.pdfKey }
  } catch (e) { if (e instanceof AppError && e.status === 404) return null; throw e }
}
/** /r/[token]; null when the visitor may not see a report. */
export async function clientReport(token: string) {
  try { await enforceIp('report-page', 60, 300) } catch (e) { if (e instanceof AppError) return null; throw e }
  const link = await openReportLink(token)
  if (!link) return null
  // Only the client may see or make share links; a shared page does not even mention them.
  const shares = link.kind === 'client' ? await listShares(link.reportId) : null
  const day = (d: Date | null) => (d ? formatDate(d) : null)
  return { report: withoutKeys(link.version.snapshot), shares: shares && shares.map((s) => ({ id: s.id, label: s.label, created: formatDate(s.createdAt), opened: day(s.openedAt), expires: day(s.expiresAt) })) }
}
