import { MAX_PHOTO_BYTES } from '@/domain/sync'
import { assertSameOrigin } from '@/server/auth/csrf'
import { requireUser } from '@/server/auth/session'
import { AppError, handle } from '@/server/errors'
import { readLimited, requireOwnInspection } from '@/server/inspections/access'
import { uploadPhoto } from '@/server/inspections/photos'

/** multipart/form-data: meta (JSON, see photoMetaSchema) and file. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req)
    const user = await requireUser('engineer')
    const { id } = await params
    await requireOwnInspection(id, user)
    const body = await readLimited(req, MAX_PHOTO_BYTES + 50_000)
    const bad = () => new AppError(400, 'Заявката не може да се прочете.', 'invalid')
    const form = await new Response(new Uint8Array(body), { headers: { 'Content-Type': req.headers.get('content-type') ?? '' } }).formData().catch(() => { throw bad() })
    const file = form.get('file')
    let meta: unknown
    try {
      meta = JSON.parse(String(form.get('meta')))
    } catch {
      throw bad()
    }
    if (!(file instanceof Blob)) throw bad()
    return Response.json(await uploadPhoto(id, user, meta, Buffer.from(await file.arrayBuffer())), { headers: { 'Cache-Control': 'private, no-store' } })
  })
}
