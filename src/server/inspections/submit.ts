import 'server-only'
import { DateTime } from 'luxon'
import { missing, type MissingItem } from '@/domain/checklist/completeness'
import { ZONE } from '@/domain/time'
import type { Severity } from '@/generated/prisma/client'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { afterCommit, engineerEdits, type StaffUser } from '../findings/access'
import { recalculateFindings } from '../findings'
import { flushMessages, notify } from '../messaging/notify'
import { transition } from '../workflow/transition'
import { loadInspectionInput } from './load'

/** Required questions without an answer. They reach the report as „не е проверено“, never as fine. */
export async function missingAnswers(inspectionId: string, tx: Tx = db): Promise<MissingItem[]> {
  const input = await loadInspectionInput(inspectionId, tx)
  const groups = await tx.photo.groupBy({ by: ['scope', 'questionKey'], where: { inspectionId, deletedAt: null, kind: 'photo' }, _count: { _all: true } })
  return missing(input, Object.fromEntries(groups.map((g) => [`${g.scope}|${g.questionKey}`, g._count._all])))
}
export const missingKey = (m: MissingItem) => `${m.scope}|${m.questionKey}`

/** Active findings of the given levels that fail `bad`. */
export async function findingsWhere(tx: Tx, inspectionId: string, levels: Severity[], bad: 'no_photo' | 'no_recommendation') {
  const list = await tx.finding.findMany({
    where: { inspectionId, active: true, severity: { in: levels } },
    select: { id: true, title: true, recommendation: true, noPhotoReason: true, photos: { where: { photo: { deletedAt: null } }, select: { photoId: true } } },
  })
  return list.filter((f) => (bad === 'no_photo' ? !f.photos.length && !f.noPhotoReason?.trim() : !f.recommendation?.trim()))
}
export const quoteTitles = (list: { title: string }[]) => list.map((f) => `„${f.title}“`).join(', ')

/** End of the next calendar day in Sofia: „докладът е готов на следващия ден“. */
export const reportDueAt = (visit: Date) => DateTime.fromJSDate(visit, { zone: ZONE }).plus({ days: 1 }).endOf('day').set({ millisecond: 0 }).toJSDate()

/** `confirmedMissing` are the unanswered questions the engineer saw and accepted; any other one stops the submission. */
export async function submitInspection(user: StaffUser, inspectionId: string, a: { confirmedMissing: string[] }) {
  const messages = await db.$transaction(async (tx) => {
    const i = await engineerEdits(tx, user, inspectionId)
    if (!i.setupConfirmedAt) throw new AppError(409, 'Първо потвърдете настройката на огледа.', 'setup_required')
    await recalculateFindings(tx, inspectionId)
    const confirmed = new Set(a.confirmedMissing)
    const open = (await missingAnswers(inspectionId, tx)).filter((m) => !confirmed.has(missingKey(m)))
    if (open.length) throw new AppError(409, `Има въпроси без отговор (${open.length}). Отговорете или потвърдете, че остават непроверени.`, 'missing_answers')
    const noPhoto = await findingsWhere(tx, inspectionId, ['red'], 'no_photo')
    if (noPhoto.length) throw new AppError(409, `Червена констатация без снимка: ${quoteTitles(noPhoto)}. Добавете снимка или напишете причина.`, 'red_without_photo')
    const now = new Date()
    await tx.inspection.update({ where: { id: inspectionId }, data: { submittedAt: now, summaryConfirmedAt: null, returnNote: null } })
    // Counted from the visit, not from a late submission (D35). A second submission after a return keeps the first deadline.
    await tx.report.upsert({ where: { inspectionId }, create: { inspectionId, number: i.request.number, dueAt: reportDueAt(i.startedAt ?? now) }, update: {} })
    await transition(tx, { requestId: i.requestId, to: 'submitted', actor: user })
    return notify(tx, { type: 'inspection.submitted', inspectionId })
  }, { timeout: 20_000 })
  await afterCommit(() => flushMessages(messages))
}
