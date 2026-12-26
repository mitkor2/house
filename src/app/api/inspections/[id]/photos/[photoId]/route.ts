import { requireUser } from '@/server/auth/session'
import { handle, notFound } from '@/server/errors'
import { photoUrl } from '@/server/inspections/photos'
import { z } from 'zod'

/** Stable address for <img>: checks rights every time and redirects to a link that lives minutes. ?v=view|report|original */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  return handle(async () => {
    const user = await requireUser()
    const { id, photoId } = await params
    if (!z.uuid().safeParse(photoId).success) throw notFound()
    const variant = z.enum(['view', 'report', 'original']).catch('view').parse(new URL(req.url).searchParams.get('v'))
    return new Response(null, { status: 302, headers: { Location: await photoUrl(id, photoId, user, variant), 'Cache-Control': 'private, no-store' } })
  })
}
