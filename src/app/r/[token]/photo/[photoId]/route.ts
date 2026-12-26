import { handle, notFound } from '@/server/errors'
import { openReportLink } from '@/server/report/links'
import { photosOf } from '@/domain/report/view'
import { storage } from '@/server/storage'

/** Checks the link on every picture, then hands out a short-lived address. Only pictures printed in the report. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; photoId: string }> }) {
  return handle(async () => {
    const { token, photoId } = await params
    const link = await openReportLink(token)
    const photo = link && photosOf(link.version.snapshot).find((p) => p.id === photoId)
    if (!photo) throw notFound()
    return new Response(null, { status: 302, headers: { Location: await storage().signedUrl(photo.storageKey, { ttlSec: 60 }) } })
  })
}
