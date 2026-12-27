import 'server-only'
import { z } from 'zod'
import { countSentences, SUMMARY_MAX_SENTENCES } from '@/domain/findings'
import { REVIEWABLE, type Status } from '@/domain/workflow'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError, forbidden, notFound } from '../errors'
import { afterCommit, reviewerEdits, type StaffUser } from '../findings/access'
import { clientText } from '../findings/edit'
import { findingsWhere, quoteTitles } from '../inspections/submit'
import { flushMessages, notify } from '../messaging/notify'
import { enqueue } from '../queue'
import { createReportVersion } from '../report/version'
import { erased, isErased } from '../requests/access'
import { transition } from '../workflow/transition'

const REOPENABLE: Status[] = ['approved', 'sent', 'closed']
const parseReason = (reason: string) => z.object({ reason: z.string().trim().min(3, 'Напишете причина.').max(2000) }).parse({ reason }).reason
const summarySchema = z.object({
  summary: clientText(1200, 'Напишете обобщение.').refine((s) => countSentences(s) <= SUMMARY_MAX_SENTENCES, 'Обобщението е до три изречения.'),
})

/** Never lists the user's own inspections. */
export async function reviewQueue(user: StaffUser, statuses: Status[], take = 100) {
  return db.inspection.findMany({
    where: { engineerId: { not: user.id }, request: { status: { in: statuses } } },
    orderBy: [{ submittedAt: statuses.includes('submitted') ? 'asc' : 'desc' }],
    take,
    select: {
      id: true, submittedAt: true, reviewerId: true, engineer: { select: { name: true } }, reviewer: { select: { name: true } }, report: { select: { dueAt: true } },
      request: { select: { number: true, status: true, property: { select: { type: true, city: true, district: true } } } },
      findings: { where: { active: true, severity: { in: ['red', 'yellow'] } }, select: { severity: true } },
    },
  })
}
/** 404 for the user's own inspection and for one that has not been submitted yet. */
export async function assertCanOpenReview(user: StaffUser, inspectionId: string) {
  if (!user.roles.includes('reviewer') && !user.roles.includes('admin')) throw forbidden()
  const i = await db.inspection.findUnique({ where: { id: inspectionId }, select: { engineerId: true, request: { select: { status: true } } } })
  if (!i || i.engineerId === user.id || !REVIEWABLE.includes(i.request.status)) throw notFound()
}

/** Starts the review of a submitted inspection, or takes over one that somebody else started. */
export async function startReview(user: StaffUser, inspectionId: string) {
  await db.$transaction(async (tx) => {
    const i = await reviewerEdits(tx, user, inspectionId, ['submitted', 'in_review'], false)
    if (i.request.status === 'submitted') await transition(tx, { requestId: i.requestId, to: 'in_review', actor: user })
    else if (i.reviewerId !== user.id) await audit({ actorId: user.id, action: 'review.take_over', entity: 'inspection', entityId: inspectionId, details: { from: i.reviewerId } }, tx)
    await tx.inspection.update({ where: { id: inspectionId }, data: { reviewerId: user.id, ...(i.reviewerId !== user.id ? { summaryConfirmedAt: null } : {}) } })
  })
}

export async function saveSummary(user: StaffUser, inspectionId: string, raw: string, confirm: boolean) {
  const { summary } = summarySchema.parse({ summary: raw })
  await db.$transaction(async (tx) => {
    await reviewerEdits(tx, user, inspectionId)
    await tx.inspection.update({ where: { id: inspectionId }, data: { summary, summaryConfirmedAt: confirm ? new Date() : null } })
    await audit({ actorId: user.id, action: confirm ? 'review.summary_confirmed' : 'review.summary_saved', entity: 'inspection', entityId: inspectionId }, tx)
  })
}

export async function returnToEngineer(user: StaffUser, inspectionId: string, rawNote: string) {
  const text = parseReason(rawNote)
  const messages = await db.$transaction(async (tx) => {
    const i = await reviewerEdits(tx, user, inspectionId)
    await transition(tx, { requestId: i.requestId, to: 'returned', actor: user, note: text })
    await tx.inspection.update({ where: { id: inspectionId }, data: { returnNote: text, summaryConfirmedAt: null } })
    return notify(tx, { type: 'inspection.returned', inspectionId })
  })
  await afterCommit(() => flushMessages(messages))
}

/** Everything that still stops approval, in words for the reviewer. */
export async function approvalBlockers(tx: Tx, inspectionId: string): Promise<string[]> {
  const { summary, summaryConfirmedAt } = await tx.inspection.findUniqueOrThrow({ where: { id: inspectionId }, select: { summary: true, summaryConfirmedAt: true } })
  const noText = await findingsWhere(tx, inspectionId, ['red', 'yellow'], 'no_recommendation')
  const noPhoto = await findingsWhere(tx, inspectionId, ['red'], 'no_photo')
  return [
    ...(summary?.trim() && summaryConfirmedAt ? [] : ['Обобщението не е потвърдено.']),
    ...(noText.length ? [`Няма препоръка: ${quoteTitles(noText)}.`] : []),
    ...(noPhoto.length ? [`Червена констатация без снимка и без причина: ${quoteTitles(noPhoto)}.`] : []),
  ]
}

/** The one place where a report becomes final. All conditions are checked here, whatever the screen allowed. */
export async function approveInspection(user: StaffUser, inspectionId: string) {
  const { reportVersionId } = await db.$transaction(async (tx) => {
    const i = await reviewerEdits(tx, user, inspectionId)
    const blockers = await approvalBlockers(tx, inspectionId)
    if (blockers.length) throw new AppError(409, blockers.join(' '), 'not_ready')
    // A correction carries the reason it was reopened for into the new version (D17).
    const reopened = await tx.requestEvent.findFirst({
      where: { requestId: i.requestId, toStatus: 'in_review', fromStatus: { in: ['approved', 'sent', 'closed'] } }, orderBy: { createdAt: 'desc' }, select: { note: true },
    })
    await transition(tx, { requestId: i.requestId, to: 'approved', actor: user })
    await tx.inspection.update({ where: { id: inspectionId }, data: { approvedAt: new Date() } })
    return createReportVersion(tx, { inspectionId, approvedById: user.id, reason: reopened?.note ?? null })
  }, { timeout: 30_000 })
  await afterCommit(() => enqueue('report.pdf', { reportVersionId }, { singletonKey: reportVersionId }))
}

/** Correction after approval: back to review with a reason; approving again makes a new version and keeps the old one. */
export async function reopenForCorrection(user: StaffUser, inspectionId: string, rawReason: string) {
  // Printed in the new version, so it follows the rules for client text.
  const { reason } = z.object({ reason: clientText(2000, 'Напишете причина.') }).parse({ reason: parseReason(rawReason) })
  await db.$transaction(async (tx) => {
    const i = await reviewerEdits(tx, user, inspectionId, REOPENABLE, false)
    if (isErased(i.request)) throw erased()
    await transition(tx, { requestId: i.requestId, to: 'in_review', actor: user, note: reason })
    await tx.inspection.update({ where: { id: inspectionId }, data: { reviewerId: user.id, approvedAt: null, summaryConfirmedAt: null } })
  })
}
