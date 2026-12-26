import { reportLabel } from '@/domain/report/view'
import { handle } from '@/server/errors'
import { enforceIp } from '@/server/rate-limit'
import { openReportLink } from '@/server/report/links'
import { storage } from '@/server/storage'

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    await enforceIp('report-pdf', 30, 300)
    const { token } = await params
    const link = await openReportLink(token)
    // The page explains in words why the link does not work.
    if (!link) return new Response(null, { status: 302, headers: { Location: `/r/${encodeURIComponent(token)}` } })
    const name = `House-Check-${reportLabel(link.version.snapshot).replace(' ', '-')}.pdf`
    return new Response(null, { status: 302, headers: { Location: await storage().signedUrl(link.version.pdfKey, { ttlSec: 120, downloadName: name }) } })
  })
}
