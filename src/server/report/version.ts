import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { FORBIDDEN_WORDS } from '@/domain/findings'
import type { ReportSnapshot } from '@/domain/report/types'
import { canonicalJson } from '@/domain/report/build'
import { audit } from '../audit'
import { sha256 } from '../crypto'
import type { Tx } from '../db'
import { AppError, notFound } from '../errors'
import { loadReportSnapshot, reportDueAt } from './snapshot'

/** First text from the inspection with a word the company never uses (D37). Answers, captions and room names come from the device unchecked. */
function forbiddenText({ findings, notes, rooms, measurements, inventory, notChecked, plan }: ReportSnapshot): string | null {
  const find = (v: unknown): string | null => {
    if (typeof v === 'string') return FORBIDDEN_WORDS.test(v) ? v.slice(0, 200) : null
    if (!v || typeof v !== 'object') return null
    for (const x of Object.values(v)) { const hit = find(x); if (hit) return hit }
    return null
  }
  return find([findings, notes, rooms, measurements, inventory, notChecked, plan])
}

/**
 * Called by the approve action in the same transaction as in_review -> approved. Caller enqueues 'report.pdf' after commit.
 * The confirmed summary and the recommendations must already be saved. From the second version on a reason is required.
 */
export async function createReportVersion(tx: Tx, a: { inspectionId: string; approvedById: string; reason: string | null }): Promise<{ reportVersionId: string; version: number }> {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM inspections WHERE id = ${a.inspectionId}::uuid FOR UPDATE`
  if (!locked.length) throw notFound()
  const i = await tx.inspection.findUniqueOrThrow({
    where: { id: a.inspectionId },
    select: { engineerId: true, startedAt: true, submittedAt: true, summary: true, summaryConfirmedAt: true, request: { select: { number: true, status: true } } },
  })
  if (i.engineerId === a.approvedById) throw new AppError(403, 'Не може да проверявате или одобрявате собствен оглед.', 'own_inspection')
  if (i.request.status !== 'in_review' && i.request.status !== 'approved') throw new AppError(409, 'Докладът не е на проверка.', 'not_allowed')
  if (!i.summary?.trim() || !i.summaryConfirmedAt) throw new AppError(422, 'Напишете или потвърдете обобщението.', 'summary_required')

  const report = await tx.report.upsert({
    where: { inspectionId: a.inspectionId }, update: {},
    create: { inspectionId: a.inspectionId, number: i.request.number, dueAt: reportDueAt(i.startedAt ?? i.submittedAt ?? new Date()) },
    select: { id: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } } },
  })
  const version = (report.versions[0]?.version ?? 0) + 1
  const reason = a.reason?.trim() || null
  if (version > 1 && !reason) throw new AppError(422, 'Напишете причина за новата версия.', 'reason_required')

  const approver = await tx.user.findUniqueOrThrow({ where: { id: a.approvedById }, select: { name: true } })
  const snapshot = await loadReportSnapshot(a.inspectionId, { version, versionReason: version > 1 ? reason : null, issuedAt: new Date(), reviewerName: approver.name }, tx)
  const bare = snapshot.findings.find((f) => !f.recommendation)
  if (bare) throw new AppError(422, `Липсва препоръка: ${bare.room}, ${bare.title}.`, 'recommendation_required')

  const unwanted = forbiddenText(snapshot)
  if (unwanted) throw new AppError(422, `Не използваме думите „сертифициран“, „гарантираме“ и „патентован“. Поправете текста или върнете огледа на инженера: „${unwanted}“.`, 'forbidden_word')

  const json = canonicalJson(snapshot)
  const row = await tx.reportVersion.create({
    data: { reportId: report.id, version, snapshot: JSON.parse(json) as Prisma.InputJsonObject, snapshotSha: sha256(json), reason, approvedById: a.approvedById },
    select: { id: true },
  })
  await audit({ actorId: a.approvedById, action: 'report.version', entity: 'report', entityId: report.id, details: { version, reportVersionId: row.id } }, tx)
  return { reportVersionId: row.id, version }
}
