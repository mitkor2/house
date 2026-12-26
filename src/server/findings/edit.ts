import 'server-only'
import { z } from 'zod'
import { FORBIDDEN_WORDS } from '@/domain/findings'
import { LOCKED_RED_RULES } from '@/domain/rules'
import type { Prisma } from '@/generated/prisma/client'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError, notFound } from '../errors'
import { engineerEdits, reviewerEdits, type StaffUser } from './access'
import { createManualFinding, recalculateFindings } from './index'

/** Text a client will read. */
export const clientText = (max: number, empty = 'Полето е задължително.') =>
  z.string().trim().min(1, empty).max(max, `Най-много ${max} знака.`)
    .refine((s) => !FORBIDDEN_WORDS.test(s), 'Не използваме думите „сертифициран“, „гарантираме“ и „патентован“.')
const optional = (max: number) =>
  z.string().max(max, `Най-много ${max} знака.`).nullable().transform((s) => s?.trim() || null)
    .refine((s) => !s || !FORBIDDEN_WORDS.test(s), 'Не използваме думите „сертифициран“, „гарантираме“ и „патентован“.')
const due = z.enum(['before_signing', 'before_moving_in', 'within_month', 'at_renovation']).nullable()

export const findingPatch = z.object({
  title: clientText(200),
  observed: clientText(2000),
  recommendation: optional(2000),
  specialist: optional(200),
  due,
  severity: z.enum(['red', 'yellow', 'info']),
  /** Why the level differs; internal. */
  severityReason: z.string().trim().max(1000).optional(),
  noPhotoReason: z.string().max(1000).nullable().transform((s) => s?.trim() || null),
  photoIds: z.array(z.uuid()).max(50),
}).partial()
export type FindingPatch = z.input<typeof findingPatch>
export type EditorRole = 'engineer' | 'reviewer'

const access = (tx: Tx, user: StaffUser, role: EditorRole, inspectionId: string) =>
  role === 'engineer' ? engineerEdits(tx, user, inspectionId) : reviewerEdits(tx, user, inspectionId)

async function findingOf(tx: Tx, inspectionId: string, id: string) {
  return (await tx.finding.findFirst({ where: { id, inspectionId }, include: { photos: { orderBy: { sortOrder: 'asc' }, select: { photoId: true } } } })) ?? Promise.reject(notFound())
}
const invalid = (field: string, message: string) => new z.ZodError([{ code: 'custom', path: [field], message, input: undefined }])

export async function updateFinding(user: StaffUser, role: EditorRole, inspectionId: string, findingId: string, raw: FindingPatch) {
  const { severity, severityReason, photoIds, ...text } = findingPatch.parse(raw)
  await db.$transaction(async (tx) => {
    await access(tx, user, role, inspectionId)
    const f = await findingOf(tx, inspectionId, findingId)
    if (!f.active) throw new AppError(409, 'Констатацията вече не е активна. Презаредете страницата.', 'inactive')
    const data: Prisma.FindingUncheckedUpdateInput = {}
    const edited = new Set(f.editedFields)
    const changed: string[] = []
    for (const [k, v] of Object.entries(text) as [keyof typeof text, string | null][]) {
      if (v === undefined || f[k] === v) continue
      Object.assign(data, { [k]: v })
      changed.push(k)
      edited.add(k)
    }
    if (severity && severity !== f.severity) {
      if (f.ruleKey && LOCKED_RED_RULES.includes(f.ruleKey) && severity !== 'red')
        throw invalid('severity', 'Парапет под нормата остава червен.')
      const undo = role === 'engineer' && severity === f.suggestedSeverity
      if (!undo && !severityReason) throw invalid('severityReason', 'Напишете защо сменяте нивото.')
      data.severity = severity
      data.severityReason = undo ? null : severityReason!
      changed.push('severity')
      if (undo) edited.delete('severity')
      else edited.add('severity')
    }
    if (photoIds) {
      const before = f.photos.map((p) => p.photoId)
      const ids = [...new Set(photoIds)]
      if (ids.join() !== before.join()) {
        // Links to photos deleted on the device are kept out of the check; new ones must belong to this inspection.
        const own = await tx.photo.findMany({ where: { id: { in: ids }, inspectionId, kind: 'photo', deletedAt: null }, select: { id: true } })
        if (own.length !== ids.length) throw notFound()
        await tx.findingPhoto.deleteMany({ where: { findingId } })
        await tx.findingPhoto.createMany({ data: ids.map((photoId, sortOrder) => ({ findingId, photoId, sortOrder })) })
        changed.push('photos')
        edited.add('photos')
      }
    }
    if (!changed.length) return
    await tx.finding.update({ where: { id: f.id }, data: { ...data, editedFields: [...edited] } })
    await audit({ actorId: user.id, action: 'finding.edit', entity: 'finding', entityId: f.id, details: { fields: changed, ...(data.severity ? { from: f.severity, to: severity! } : {}) } }, tx)
  })
}

export async function dismissFinding(user: StaffUser, inspectionId: string, findingId: string, rawReason: string) {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Напишете причина.').max(1000) }).parse({ reason: rawReason })
  await db.$transaction(async (tx) => {
    await engineerEdits(tx, user, inspectionId)
    const f = await findingOf(tx, inspectionId, findingId)
    if (f.ruleKey && LOCKED_RED_RULES.includes(f.ruleKey))
      throw new AppError(409, 'Парапет под нормата не се отхвърля. Ако мярката е грешна, поправете я във въпросника.', 'locked')
    await tx.finding.update({ where: { id: f.id }, data: { active: false, dismissedReason: reason } })
    await audit({ actorId: user.id, action: 'finding.dismiss', entity: 'finding', entityId: f.id }, tx)
  })
}
export async function restoreFinding(user: StaffUser, inspectionId: string, findingId: string) {
  await db.$transaction(async (tx) => {
    await engineerEdits(tx, user, inspectionId)
    const f = await findingOf(tx, inspectionId, findingId)
    await tx.finding.update({ where: { id: f.id }, data: { dismissedReason: null } })
    // Comes back only if its answer still holds.
    await recalculateFindings(tx, inspectionId)
    await audit({ actorId: user.id, action: 'finding.restore', entity: 'finding', entityId: f.id }, tx)
  })
}

export const manualFinding = z.object({
  id: z.uuid(),
  scope: z.union([z.literal('general'), z.uuid()]),
  title: clientText(200),
  observed: clientText(2000),
  severity: z.enum(['red', 'yellow']),
  recommendation: optional(2000).default(null),
  specialist: optional(200).default(null),
  due: due.default(null),
  photoIds: z.array(z.uuid()).max(50).default([]),
})
export async function addManualFinding(user: StaffUser, inspectionId: string, raw: z.input<typeof manualFinding>) {
  const { recommendation, specialist, due, ...f } = manualFinding.parse(raw)
  await db.$transaction(async (tx) => {
    await engineerEdits(tx, user, inspectionId)
    const repeated = await tx.finding.count({ where: { id: f.id } })
    await createManualFinding(tx, { ...f, inspectionId, questionKey: null })
    if (repeated) return
    await tx.finding.update({ where: { id: f.id }, data: { recommendation, specialist, due } })
    await audit({ actorId: user.id, action: 'finding.create', entity: 'finding', entityId: f.id }, tx)
  })
}

const coordinate = z.number().min(0).max(1)
/** Point on the plan the engineer uploaded; null removes it. */
export async function placeOnPlan(user: StaffUser, inspectionId: string, findingId: string, planPhotoId: string, rawPoint: { x: number; y: number } | null) {
  const point = z.object({ x: coordinate, y: coordinate }).nullable().parse(rawPoint)
  await db.$transaction(async (tx) => {
    const i = await engineerEdits(tx, user, inspectionId)
    const f = await findingOf(tx, inspectionId, findingId)
    const plan = await tx.photo.findFirst({ where: { id: z.uuid().parse(planPhotoId), inspectionId, kind: 'plan', deletedAt: null }, select: { id: true } })
    if (!plan) throw notFound()
    if (i.planPhotoId !== plan.id) {
      // Points belong to one drawing; a new drawing starts empty.
      await tx.finding.updateMany({ where: { inspectionId }, data: { planX: null, planY: null } })
      await tx.inspection.update({ where: { id: inspectionId }, data: { planPhotoId: plan.id } })
    }
    await tx.finding.update({ where: { id: f.id }, data: { planX: point?.x ?? null, planY: point?.y ?? null } })
  })
}
