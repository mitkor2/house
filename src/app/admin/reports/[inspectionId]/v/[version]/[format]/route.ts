import { reportLabel } from '@/domain/report/view'
import { requireUser } from '@/server/auth/session'
import { AppError, handle, notFound } from '@/server/errors'
import { requireViewer } from '@/server/inspections/access'
import { storedVersion } from '@/server/report/admin'
import { reportDocx } from '@/server/report/docx'
import { loadPhotos } from '@/server/report/photos'
import { storage } from '@/server/storage'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
/** Any approved version, old ones included, for the team: the stored PDF or an editable Word copy. */
export async function GET(_req: Request, { params }: { params: Promise<{ inspectionId: string; version: string; format: string }> }) {
  return handle(async () => {
    const user = await requireUser()
    const { inspectionId, version, format } = await params
    await requireViewer(inspectionId, user)
    if (!/^\d{1,4}$/.test(version) || (format !== 'pdf' && format !== 'docx')) throw notFound()
    const v = await storedVersion(inspectionId, Number(version))
    const name = `House-Check-${reportLabel(v.snapshot).replace(' ', '-')}.${format}`
    if (format === 'pdf') {
      if (!v.pdfKey) throw new AppError(409, 'PDF файлът още се прави.', 'pdf_pending')
      return new Response(null, { status: 302, headers: { Location: await storage().signedUrl(v.pdfKey, { ttlSec: 120, downloadName: name }) } })
    }
    const file = await reportDocx(v.snapshot, await loadPhotos(v.snapshot))
    return new Response(new Uint8Array(file), { headers: { 'Content-Type': DOCX, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store' } })
  })
}
