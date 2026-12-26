import { requireUser } from '@/server/auth/session'
import { handle } from '@/server/errors'
import { bootstrapInspection } from '@/server/inspections/bootstrap'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser('engineer')
    return Response.json(await bootstrapInspection((await params).id, user), { headers: { 'Cache-Control': 'private, no-store' } })
  })
}
