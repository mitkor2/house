import 'server-only'
import type { SessionUser } from '../auth/session'
import type { Tx } from '../db'
import { forbidden, notFound } from '../errors'

export type Actor = Pick<SessionUser, 'id' | 'roles'>

/** Second line of defence behind requireUser('admin'): these functions touch internal money and personal data. */
export function assertAdmin(actor: Actor) {
  if (!actor.roles.includes('admin')) throw forbidden()
}
/** Serialises everything that happens to one request, in the same order as transition(). */
export async function lockRequest(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`
  if (!rows.length) throw notFound()
}
