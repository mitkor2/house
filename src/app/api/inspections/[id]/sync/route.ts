import { MAX_SYNC_BODY } from '@/domain/sync'
import { assertSameOrigin } from '@/server/auth/csrf'
import { requireUser } from '@/server/auth/session'
import { AppError, handle } from '@/server/errors'
import { readLimited } from '@/server/inspections/access'
import { syncInspection } from '@/server/inspections/sync'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req)
    const user = await requireUser('engineer')
    const text = (await readLimited(req, MAX_SYNC_BODY)).toString('utf8')
    let body: unknown
    try {
      // The database cannot store these characters; one of them would hold back everything after it.
      body = JSON.parse(text, (_key, v: unknown) => (typeof v === 'string' ? v.replaceAll('\0', '').toWellFormed() : v))
    } catch {
      throw new AppError(400, 'Заявката не може да се прочете.', 'invalid')
    }
    return Response.json(await syncInspection((await params).id, user, body), { headers: { 'Cache-Control': 'private, no-store' } })
  })
}
