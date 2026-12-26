import { requireUser } from '@/server/auth/session'
import { handle } from '@/server/errors'
import { recentRequestIds } from '@/server/requests/list'

/** Polled by the admin screens to announce new requests. */
export const GET = () =>
  handle(async () => {
    await requireUser('admin')
    return Response.json({ ids: await recentRequestIds() }, { headers: { 'Cache-Control': 'private, no-store' } })
  })
