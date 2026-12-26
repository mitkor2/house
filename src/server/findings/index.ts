import 'server-only'
import { visibleScopes } from '@/domain/checklist/visibility'
import { LOCKED_RED_RULES, suggestFindings } from '@/domain/rules'
import type { Prisma, RecommendationTemplate } from '@/generated/prisma/client'
import type { Tx } from '../db'
import { AppError, notFound } from '../errors'
import { loadInspectionInput } from '../inspections/load'

/** Every write to findings, submission and review takes this lock first, then the request row. */
export async function lockInspection(tx: Tx, inspectionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM inspections WHERE id = ${inspectionId}::uuid FOR UPDATE`
  if (!rows.length) throw notFound()
}

type Template = Pick<RecommendationTemplate, 'matchKey' | 'text' | 'specialist' | 'due'>
/** Rule first, then the field of a repeater row („window.works“), then the question. */
function pickTemplate(templates: Map<string | null, Template>, f: { ruleKey: string | null; dedupeKey: string; questionKey: string }) {
  return templates.get(f.ruleKey) ?? templates.get(f.dedupeKey.split('|')[1]!) ?? templates.get(f.questionKey) ?? null
}
const isDefect = (s: string) => s === 'red' || s === 'yellow'

/** Upserts suggestions by dedupeKey; keeps fields people edited; deactivates stale ones. Idempotent. */
export async function recalculateFindings(tx: Tx, inspectionId: string): Promise<void> {
  await lockInspection(tx, inspectionId)
  const input = await loadInspectionInput(inspectionId, tx)
  const suggestions = suggestFindings(input)
  const existing = await tx.finding.findMany({ where: { inspectionId }, include: { photos: { select: { photoId: true } } } })
  const photos = await tx.photo.findMany({ where: { inspectionId, deletedAt: null, kind: 'photo' }, orderBy: { takenAt: 'asc' }, select: { id: true, scope: true, questionKey: true, entryId: true } })
  const library = await tx.recommendationTemplate.findMany({ where: { active: true, matchKey: { not: null } }, orderBy: { title: 'asc' }, select: { matchKey: true, text: true, specialist: true, due: true } })
  const templates = new Map<string | null, Template>()
  for (const t of library) if (!templates.has(t.matchKey)) templates.set(t.matchKey, t)
  const byKey = new Map(existing.map((f) => [f.dedupeKey, f]))
  const attach = async (findingId: string, editedFields: string[], linked: Set<string>, ids: string[]) => {
    const add = editedFields.includes('photos') ? [] : ids.filter((id) => !linked.has(id))
    if (add.length) await tx.findingPhoto.createMany({ data: add.map((photoId, n) => ({ findingId, photoId, sortOrder: linked.size + n })), skipDuplicates: true })
  }

  for (const [sortOrder, s] of suggestions.entries()) {
    const old = byKey.get(s.dedupeKey)
    byKey.delete(s.dedupeKey)
    const edited = new Set(old?.editedFields)
    const locked = s.ruleKey !== null && LOCKED_RED_RULES.includes(s.ruleKey)
    const severity = old && edited.has('severity') && !locked ? old.severity : s.severity
    const template = isDefect(severity) ? pickTemplate(templates, s) : null
    const auto = {
      title: s.title, observed: s.observed, severity,
      recommendation: template?.text ?? old?.recommendation ?? null,
      specialist: template ? template.specialist : (old?.specialist ?? null),
      due: template ? template.due : (old?.due ?? null),
    }
    const data: Prisma.FindingUncheckedUpdateInput = {
      ...Object.fromEntries(Object.entries(auto).filter(([k]) => k === 'severity' || !edited.has(k))),
      measurement: s.measurement, suggestedSeverity: s.severity, sortOrder,
      active: !old?.dismissedReason,
    }
    let id = old?.id
    if (!old) {
      id = (await tx.finding.create({
        data: {
          ...auto, inspectionId, dedupeKey: s.dedupeKey, scope: s.scope, questionKey: s.questionKey, ruleKey: s.ruleKey, entryId: s.entryId,
          source: s.source, measurement: s.measurement, suggestedSeverity: s.severity, sortOrder,
        },
        select: { id: true },
      })).id
    } else if (Object.entries(data).some(([k, v]) => old[k as keyof typeof old] !== v)) {
      await tx.finding.update({ where: { id: old.id }, data })
    }
    await attach(id!, old?.editedFields ?? [], new Set(old?.photos.map((p) => p.photoId)),
      photos.filter((p) => p.scope === s.scope && p.questionKey === s.questionKey && (!s.entryId || p.entryId === s.entryId)).map((p) => p.id))
  }

  // What is left was not suggested this time.
  const scopes = new Set(visibleScopes(input).map((v) => v.scope))
  for (const f of byKey.values()) {
    const manual = f.source === 'manual' || f.source === 'note'
    // A person's own finding lives as long as its room does.
    const active = manual && scopes.has(f.scope) && !f.dismissedReason
    if (f.active !== active) await tx.finding.update({ where: { id: f.id }, data: { active } })
    // A photo taken for a manual finding may arrive after it; the device marks it with entryId = finding id.
    if (manual) await attach(f.id, f.editedFields, new Set(f.photos.map((p) => p.photoId)), photos.filter((p) => p.entryId === f.id).map((p) => p.id))
  }
}

/**
 * Called by the sync API and the findings screen. `id` comes from the device: repeating the call changes nothing,
 * except that photos which had not arrived the first time are linked.
 */
export async function createManualFinding(
  tx: Tx,
  f: { id: string; inspectionId: string; scope: string; questionKey: string | null; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] },
): Promise<void> {
  await lockInspection(tx, f.inspectionId)
  const existing = await tx.finding.findUnique({ where: { id: f.id }, select: { inspectionId: true, editedFields: true } })
  if (existing && existing.inspectionId !== f.inspectionId) throw notFound()
  if (!existing) {
    if (f.scope !== 'general' && !(await tx.inspectionRoom.findFirst({ where: { id: f.scope, inspectionId: f.inspectionId, deletedAt: null }, select: { id: true } })))
      throw new AppError(422, 'Помещението не е намерено.', 'unknown_scope')
    await tx.finding.create({
      data: {
        id: f.id, inspectionId: f.inspectionId, dedupeKey: `manual:${f.id}`, scope: f.scope, questionKey: f.questionKey, source: 'manual',
        title: f.title, observed: f.observed, severity: f.severity, suggestedSeverity: f.severity, sortOrder: 10_000,
      },
    })
  }
  if (existing?.editedFields.includes('photos') || !f.photoIds.length) return
  const photos = await tx.photo.findMany({ where: { id: { in: f.photoIds }, inspectionId: f.inspectionId, kind: 'photo' }, select: { id: true } })
  const known = new Set(photos.map((p) => p.id))
  await tx.findingPhoto.createMany({ data: f.photoIds.filter((id) => known.has(id)).map((photoId, sortOrder) => ({ findingId: f.id, photoId, sortOrder })), skipDuplicates: true })
}
