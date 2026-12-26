import 'server-only'
import { z } from 'zod'
import type { SessionUser } from '../auth/session'
import { db, type Tx } from '../db'
import { AppError, notFound } from '../errors'
import type { Checklist } from '@/domain/checklist/types'
import { ACCEPTS_SETUP, EDITABLE, findQuestion, lockedMessage } from '@/domain/sync'
import { REVIEWABLE, type Status } from '@/domain/workflow'

const isUuid = (id: string) => z.uuid().safeParse(id).success

/** Before the visit starts the appointment decides whose it is: it may have moved to a colleague after the first opening. */
const heldBy = (id: string, userId: string) => ({
  id, engineerId: userId,
  OR: [{ request: { status: { not: 'scheduled' as const } } }, { request: { appointments: { some: { status: 'active' as const, engineerId: userId } } } }],
})
export const holds = async (tx: Tx, inspectionId: string, userId: string) => (await tx.inspection.count({ where: heldBy(inspectionId, userId) })) > 0

/** Only the engineer who holds the inspection. Everyone else, admins included, gets 404. */
export async function requireOwnInspection(inspectionId: string, user: SessionUser): Promise<{ id: string; requestId: string }> {
  const i = isUuid(inspectionId) && user.roles.includes('engineer')
    ? await db.inspection.findFirst({ where: heldBy(inspectionId, user.id), select: { id: true, requestId: true } })
    : null
  if (!i) throw notFound()
  return i
}
/** Serialises device writes with each other and with transition(), which locks the same row. */
export async function lockStatus(tx: Tx, requestId: string): Promise<Status> {
  const [row] = await tx.$queryRaw<{ status: Status }[]>`SELECT status::text AS status FROM requests WHERE id = ${requestId}::uuid FOR UPDATE`
  if (!row) throw notFound()
  return row.status
}
export function assertEditable(status: Status, isSetup = false) {
  if (!ACCEPTS_SETUP.includes(status)) throw new AppError(409, lockedMessage(status), 'locked')
  if (!isSetup && !EDITABLE.includes(status)) throw later('Първо се изпраща потвърдената настройка на огледа.')
}
/** Photos, drafts and versions: the assigned engineer, admins, and reviewers once the inspection was handed in. */
export async function requireViewer(inspectionId: string, user: SessionUser): Promise<void> {
  const i = isUuid(inspectionId) ? await db.inspection.findUnique({ where: { id: inspectionId }, select: { engineerId: true, request: { select: { status: true } } } }) : null
  if (!i || !(i.engineerId === user.id || user.roles.includes('admin') || (user.roles.includes('reviewer') && REVIEWABLE.includes(i.request.status)))) throw notFound()
}
/** Reads a body without ever holding more than `max` bytes. */
export async function readLimited(req: Request, max: number): Promise<Buffer> {
  const tooLarge = () => new AppError(413, 'Файлът или заявката са твърде големи.', 'too_large')
  if (Number(req.headers.get('content-length') ?? 0) > max) throw tooLarge()
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = req.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/** The operation is fine but something it needs has not arrived yet. */
export const later = (message: string) => new AppError(409, message, 'retry')
export const refuse = (message: string) => new AppError(422, message, 'invalid')

/** The scope is 'general' or a room of this inspection, and the question is asked there in the pinned version. */
export async function assertTarget(tx: Tx, checklist: Checklist, inspectionId: string, scope: string, questionKey: string | null) {
  let kind: string | null = null
  if (scope !== 'general') {
    // A room removed on another device still accepts its answers: they stay stored and hidden.
    const room = await tx.inspectionRoom.findFirst({ where: { id: scope, inspectionId }, select: { kind: true } })
    if (!room) throw later('Помещението още не е изпратено.')
    kind = room.kind
  }
  if (questionKey !== null && !findQuestion(checklist, kind, questionKey)) throw refuse('Този въпрос не е в чек-листа на огледа.')
}
