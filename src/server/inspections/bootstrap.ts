import 'server-only'
import type { AnswerValue, Checklist, InspectionContext } from '@/domain/checklist/types'
import type { Annotation, Bootstrap } from '@/domain/sync'
import type { SessionUser } from '../auth/session'
import { db } from '../db'
import { notFound } from '../errors'
import { requireOwnInspection } from './access'

/** Everything the engineer's device needs to work without a connection. */
export async function bootstrapInspection(inspectionId: string, user: SessionUser): Promise<Bootstrap> {
  await requireOwnInspection(inspectionId, user)
  const i = await db.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      id: true, packageLevel: true, context: true, setupConfirmedAt: true, returnNote: true,
      request: { select: { number: true, status: true, property: { select: { city: true, district: true, address: true } } } },
      checklistVersion: { select: { content: true } },
      rooms: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' }, select: { id: true, kind: true, name: true, sortOrder: true } },
      answers: { select: { scope: true, questionKey: true, value: true, note: true, rev: true, answeredAt: true } },
      photos: { where: { deletedAt: null }, orderBy: { takenAt: 'asc' }, select: { id: true, scope: true, questionKey: true, entryId: true, kind: true, caption: true, annotations: true } },
    },
  })
  if (!i) throw notFound()
  const p = i.request.property
  return {
    userId: user.id,
    id: i.id,
    requestNumber: i.request.number,
    status: i.request.status,
    returnNote: i.returnNote,
    address: [p.city, p.district, p.address].filter(Boolean).join(', '),
    packageLevel: i.packageLevel,
    checklist: i.checklistVersion.content as unknown as Checklist,
    context: i.context as unknown as InspectionContext,
    setupConfirmed: i.setupConfirmedAt !== null,
    rooms: i.rooms,
    answers: i.answers.map((a) => ({ ...a, value: a.value as AnswerValue | null, answeredAt: a.answeredAt.toISOString() })),
    photos: i.photos.map((x) => ({ ...x, kind: x.kind === 'plan' ? 'plan' : 'photo', annotations: x.annotations as Annotation[] })),
  }
}
