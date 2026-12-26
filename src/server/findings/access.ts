import 'server-only'
import type { Status } from '@/domain/workflow'
import { TRANSITION_ERROR_LABEL } from '@/domain/workflow'
import type { SessionUser } from '../auth/session'
import { db, type Tx } from '../db'
import { AppError, forbidden, notFound } from '../errors'
import { log } from '../log'
import { lockInspection } from './index'

export type StaffUser = Pick<SessionUser, 'id' | 'roles'>
export const ENGINEER_EDITS: Status[] = ['in_progress', 'returned']
const wrongState = () => new AppError(409, 'Огледът вече не е в състояние, в което може да го променяте. Презаредете страницата.', 'wrong_state')

const select = {
  id: true, requestId: true, engineerId: true, reviewerId: true, setupConfirmedAt: true, startedAt: true, summary: true, summaryConfirmedAt: true, planPhotoId: true,
  request: { select: { number: true, status: true, trackTokenHash: true } },
} as const
const find = async (tx: Tx, id: string) => (await tx.inspection.findUnique({ where: { id }, select })) ?? Promise.reject(notFound())

/** The engineer's own inspection, locked, while it may be edited. Anyone else gets 404. */
export async function engineerEdits(tx: Tx, user: StaffUser, inspectionId: string) {
  await ownInspection(user, inspectionId, tx)
  await lockInspection(tx, inspectionId)
  const i = await find(tx, inspectionId)
  if (i.engineerId !== user.id) throw notFound()
  if (!ENGINEER_EDITS.includes(i.request.status)) throw wrongState()
  return i
}
export async function ownInspection(user: StaffUser, inspectionId: string, tx: Tx = db) {
  const i = await find(tx, inspectionId)
  if (i.engineerId !== user.id || !user.roles.includes('engineer')) throw notFound()
  return i
}

const canReview = (u: StaffUser) => u.roles.includes('reviewer') || u.roles.includes('admin')
/** Locked, in one of `statuses`, and never the user's own inspection. `assigned` also requires that this person is the one reviewing. */
export async function reviewerEdits(tx: Tx, user: StaffUser, inspectionId: string, statuses: Status[] = ['in_review'], assigned = true) {
  if (!canReview(user)) throw forbidden()
  await lockInspection(tx, inspectionId)
  const i = await find(tx, inspectionId)
  if (i.engineerId === user.id) throw new AppError(403, TRANSITION_ERROR_LABEL.own_inspection, 'own_inspection')
  if (!statuses.includes(i.request.status)) throw wrongState()
  if (assigned && i.reviewerId !== user.id) throw new AppError(409, 'Проверката е поета от друг човек. Поемете я, за да продължите.', 'not_assigned')
  return i
}

/** Queueing must not undo or hide a committed change; the worker's schedules pick up what was lost. */
export async function afterCommit(fn: () => Promise<void>) {
  try {
    await fn()
  } catch (err) {
    log.error({ err }, 'enqueue after commit failed')
  }
}
