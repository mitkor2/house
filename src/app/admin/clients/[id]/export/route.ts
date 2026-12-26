import { z } from 'zod'
import { audit } from '@/server/audit'
import { requireUser } from '@/server/auth/session'
import { handle, notFound } from '@/server/errors'
import { exportClient } from '@/server/maintenance'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser('admin')
    const id = z.uuid().safeParse((await params).id)
    if (!id.success) throw notFound()
    const data = await exportClient(id.data)
    await audit({ actorId: user.id, action: 'privacy.exported', entity: 'client', entityId: id.data })
    return new Response(JSON.stringify(data, null, 2), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="housecheck-client-${id.data.slice(0, 8)}.json"`, 'Cache-Control': 'private, no-store' },
    })
  })
}
