import 'server-only'
import type { InspectionInput } from '@/domain/checklist/visibility'
import type { AnswerRecord, Checklist, InspectionContext } from '@/domain/checklist/types'
import { db, type Tx } from '../db'
import { notFound } from '../errors'

/**
 * Answers, rooms and the pinned checklist version, ready for visibleScopes() and suggestFindings().
 * A cleared answer stays in the table as JSON null (its revision and note are still needed) and is left out here.
 */
export async function loadInspectionInput(inspectionId: string, tx: Tx = db): Promise<InspectionInput> {
  const i = await tx.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      context: true, packageLevel: true,
      checklistVersion: { select: { content: true } },
      rooms: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' }, select: { id: true, kind: true, name: true, sortOrder: true } },
      answers: { select: { scope: true, questionKey: true, value: true, note: true } },
    },
  })
  if (!i) throw notFound()
  return {
    checklist: i.checklistVersion.content as unknown as Checklist,
    context: i.context as unknown as InspectionContext,
    packageLevel: i.packageLevel,
    rooms: i.rooms,
    answers: i.answers.filter((a) => a.value !== null) as unknown as AnswerRecord[],
  }
}
