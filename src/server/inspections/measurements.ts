import 'server-only'
import type { AnswerValue } from '@/domain/checklist/types'
import type { Tx } from '../db'

/** Repeater of block "measure" in checklist.json. */
const QUESTION = 'reading'

const text = (v: AnswerValue | undefined): string | null => (v?.t === 'text' || v?.t === 'choice' ? v.v.trim() || null : null)

/** Keeps `measurements` equal to the entries of the „reading“ answer in this scope. */
export async function projectMeasurements(tx: Tx, inspectionId: string, scope: string, questionKey: string, value: AnswerValue | null) {
  if (questionKey !== QUESTION) return
  await tx.measurement.deleteMany({ where: { inspectionId, scope } })
  if (value?.t !== 'repeater') return
  await tx.measurement.createMany({
    data: value.entries.map(({ id: entryId, fields: f }) => ({
      inspectionId, scope, entryId,
      device: text(f.device), place: text(f.place), value: text(f.value), unit: text(f.unit),
      problem: f.problem?.t === 'yesno' && f.problem.v,
      photoId: f.photo?.t === 'photo' ? f.photo.photoId : null,
    })),
    skipDuplicates: true,
  })
}
