import { fileName } from '@/domain/report/view'
import { requireUser } from '@/server/auth/session'
import { handle, notFound } from '@/server/errors'
import { requireViewer } from '@/server/inspections/access'
import { openDraft } from '@/server/report/admin'
import { fileResponse, isFormat } from '@/server/report/file'
import { reportDocx } from '@/server/report/docx'
import { renderPdf } from '@/server/report/pdf'
import { loadPhotos } from '@/server/report/photos'

/** The report as it stands before the approval, marked as a draft on every page. Made on request and never stored; staff only. */
export async function GET(_req: Request, { params }: { params: Promise<{ inspectionId: string; format: string }> }) {
  return handle(async () => {
    const user = await requireUser()
    const { inspectionId, format } = await params
    await requireViewer(inspectionId, user)
    if (!isFormat(format)) throw notFound()
    const s = await openDraft(inspectionId)
    const photos = await loadPhotos(s)
    return fileResponse(format === 'pdf' ? await renderPdf(s, photos, true) : await reportDocx(s, photos, true), format, fileName(s, format, true))
  })
}
