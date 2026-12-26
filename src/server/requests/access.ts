import 'server-only'
import type { SessionUser } from '../auth/session'
import type { Tx } from '../db'
import { AppError, forbidden, notFound } from '../errors'

export type Actor = Pick<SessionUser, 'id' | 'roles'>

/** Second line of defence behind requireUser('admin'): these functions touch internal money and personal data. */
export function assertAdmin(actor: Actor) {
  if (!actor.roles.includes('admin')) throw forbidden()
}
/** Replaces the hash of the tracking link once the personal data of a request is erased. */
export const ERASED = 'erased:'
export const isErased = (r: { trackTokenHash: string }) => r.trackTokenHash.startsWith(ERASED)
/** Nothing personal may be written back: a second erasure would not find it. */
export const erased = () => new AppError(409, 'Личните данни по тази заявка са изтрити и тя не се променя.', 'erased')

/** Serialises everything that happens to one request, in the same order as transition(). */
export async function lockRequest(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ trackTokenHash: string }[]>`SELECT track_token_hash AS "trackTokenHash" FROM requests WHERE id = ${id}::uuid FOR UPDATE`
  if (!rows[0]) throw notFound()
  if (isErased(rows[0])) throw erased()
}
