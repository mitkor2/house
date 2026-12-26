import 'server-only'
import { randomUUID } from 'node:crypto'
import type { ReportSnapshot } from '@/domain/report/types'
import { sha256 } from '../crypto'
import { db } from '../db'
import { log } from '../log'
import { flushMessages } from '../messaging/notify'
import { storage } from '../storage'
import { sendApproved } from './deliver'
import { renderPdf } from './pdf'

/**
 * Job 'report.pdf'. Safe to run again at any point: the PDF is stored once, the client is notified once.
 * Without a client e-mail the request stays "approved" and the admin sends it from /admin/reports.
 */
export async function renderReportPdf(reportVersionId: string): Promise<void> {
  const v = await db.reportVersion.findUnique({ where: { id: reportVersionId }, select: { reportId: true, version: true, snapshot: true, pdfKey: true } })
  if (!v) return log.warn({ reportVersionId }, 'report version is gone')
  if (!v.pdfKey) {
    const pdf = await renderPdf(v.snapshot as unknown as ReportSnapshot)
    // A random part: a parallel run must not replace bytes whose hash is already recorded.
    const pdfKey = `reports/${v.reportId}/v${v.version}-${randomUUID()}.pdf`
    await storage().put(pdfKey, pdf, 'application/pdf')
    const saved = await db.reportVersion.updateMany({ where: { id: reportVersionId, pdfKey: null }, data: { pdfKey, pdfSha: sha256(pdf) } })
    if (!saved.count) await storage().delete(pdfKey)
  }
  const ids = await db.$transaction(async (tx) => {
    const newest = await tx.reportVersion.findFirst({ where: { reportId: v.reportId }, orderBy: { version: 'desc' }, select: { id: true } })
    // An older version finishing late must not go out.
    return newest?.id === reportVersionId ? sendApproved(tx, v.reportId, null) : null
  })
  if (ids) await flushMessages(ids)
}
