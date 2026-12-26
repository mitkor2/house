import 'server-only'
import { formatAnswer, sortFindings } from '@/domain/findings'
import { AnswerIndex, visibleScopes } from '@/domain/checklist/visibility'
import type { Annotation } from '@/client/inspection/types'
import { LOCKED_RED_RULES } from '@/domain/rules'
import type { FindingDue, Severity } from '@/generated/prisma/client'
import type { Status } from '@/domain/workflow'
import { db } from '../db'
import { notFound } from '../errors'
import { loadInspectionInput } from '../inspections/load'
import { storage } from '../storage'

export type PhotoView = { id: string; url: string; scope: string; questionKey: string | null; caption: string | null; annotations: Annotation[]; width: number; height: number }
export type FindingView = {
  id: string
  /** 1..n over red and yellow, as in the report; null for notes and inactive ones. */
  number: number | null
  scope: string
  room: string
  title: string
  observed: string
  measurement: string | null
  recommendation: string | null
  specialist: string | null
  due: FindingDue | null
  severity: Severity
  suggestedSeverity: Severity
  severityReason: string | null
  /** The level cannot be lowered (DECISIONS D15). */
  locked: boolean
  manual: boolean
  active: boolean
  dismissedReason: string | null
  noPhotoReason: string | null
  /** The rule rests on a norm nobody has confirmed yet. */
  unconfirmedNorm: boolean
  question: string | null
  answer: string | null
  /** INTERNAL */
  note: string | null
  photoIds: string[]
  plan: { x: number; y: number } | null
}
export type AnswerView = { key: string; label: string; answer: string; answered: boolean; notChecked: boolean; note: string | null; internal: boolean; photoIds: string[] }
export type ScopeView = { scope: string; title: string; groups: { key: string; title: string; items: AnswerView[] }[] }

/** Long enough to work through the page; the links are signed and private. */
const TTL_SEC = 2 * 3600

/** Findings, answers and photos for staff screens. No client name, phone, price or fee is selected. */
export async function loadInspectionView(inspectionId: string) {
  const [meta, input] = await Promise.all([
    db.inspection.findUnique({
      where: { id: inspectionId },
      select: {
        id: true, engineerId: true, reviewerId: true, setupConfirmedAt: true, submittedAt: true, summary: true, summaryConfirmedAt: true, returnNote: true, planPhotoId: true,
        engineer: { select: { name: true } }, reviewer: { select: { name: true } },
        request: { select: { number: true, status: true, property: { select: { type: true, city: true, district: true, address: true, areaDm2: true, floor: true } } } },
        photos: { where: { deletedAt: null }, orderBy: { takenAt: 'asc' }, select: { id: true, scope: true, questionKey: true, kind: true, reportKey: true, annotatedKey: true, annotations: true, caption: true, width: true, height: true } },
        findings: { include: { photos: { orderBy: { sortOrder: 'asc' }, select: { photoId: true } } } },
        report: { select: { dueAt: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } } } },
      },
    }),
    loadInspectionInput(inspectionId),
  ])
  if (!meta) throw notFound()
  const { photos: rawPhotos, findings: rawFindings, planPhotoId, request, ...inspection } = meta

  const store = storage()
  const all = await Promise.all(rawPhotos.map(async (p) => ({
    kind: p.kind,
    view: {
      id: p.id, url: await store.signedUrl(p.annotatedKey ?? p.reportKey, { ttlSec: TTL_SEC }), scope: p.scope, questionKey: p.questionKey, caption: p.caption,
      // Marks are drawn over the photo only until a marked copy exists.
      annotations: p.annotatedKey ? [] : (p.annotations as unknown as Annotation[]), width: p.width, height: p.height,
    } satisfies PhotoView,
  })))
  const photos = all.filter((p) => p.kind === 'photo').map((p) => p.view)
  const plans = all.filter((p) => p.kind === 'plan').map((p) => p.view)
  const plan = plans.find((p) => p.id === planPhotoId) ?? plans.at(-1) ?? null
  const live = new Set(photos.map((p) => p.id))

  const { checklist, rooms } = input
  const index = new AnswerIndex(input.answers)
  const visible = visibleScopes(input)
  const scopes: ScopeView[] = visible.map((s) => ({
    scope: s.scope, title: s.title,
    groups: s.groups.map((g) => ({
      key: g.key, title: g.title,
      items: g.items.map((i): AnswerView => {
        const a = index.get(s.scope, i.key)
        const photoIds = photos.filter((p) => p.scope === s.scope && p.questionKey === i.key).map((p) => p.id)
        const viaPhotos = i.type === 'photos' && !a && photoIds.length > 0
        return {
          key: i.key, label: i.label, answer: viaPhotos ? photoIds.length === 1 ? '1 снимка' : `${photoIds.length} снимки` : formatAnswer(i, a?.value, rooms), answered: !!a || viaPhotos,
          notChecked: a?.value.t === 'not_checked', note: a?.note?.trim() || null, internal: i.internal === true, photoIds,
        }
      }),
    })),
  }))
  const answers = new Map(scopes.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => [`${s.scope}|${i.key}`, i] as const))))
  const rules = new Map(checklist.rules.map((r) => [r.key, r]))
  const titles = new Map(visible.map((s) => [s.scope, s.title]))
  let n = 0
  const findings = sortFindings(rawFindings).map((f): FindingView => {
    const a = f.questionKey ? answers.get(`${f.scope}|${f.questionKey}`) : undefined
    const rule = f.ruleKey ? rules.get(f.ruleKey) : undefined
    return {
      id: f.id, number: f.active && (f.severity === 'red' || f.severity === 'yellow') ? ++n : null,
      scope: f.scope, room: titles.get(f.scope) ?? 'Премахнато помещение',
      title: f.title, observed: f.observed, measurement: f.measurement, recommendation: f.recommendation, specialist: f.specialist, due: f.due,
      severity: f.severity, suggestedSeverity: f.suggestedSeverity, severityReason: f.severityReason,
      locked: f.ruleKey !== null && LOCKED_RED_RULES.includes(f.ruleKey), manual: f.source === 'manual' || f.source === 'note',
      active: f.active, dismissedReason: f.dismissedReason, noPhotoReason: f.noPhotoReason,
      unconfirmedNorm: !!rule?.norm && !rule.confirmed,
      question: a?.label ?? null, answer: a?.answer ?? null, note: a?.note ?? null,
      photoIds: f.photos.map((p) => p.photoId).filter((id) => live.has(id)),
      plan: plan && plan.id === planPhotoId && f.planX !== null && f.planY !== null ? { x: f.planX, y: f.planY } : null,
    }
  })
  return { ...inspection, number: request.number, status: request.status as Status, property: request.property, stage: input.context.stage, packageLevel: input.packageLevel, findings, scopes, photos, plan }
}
export type InspectionView = Awaited<ReturnType<typeof loadInspectionView>>

export type TemplateOption = { id: string; title: string; text: string; specialist: string | null; due: FindingDue | null }
export const loadTemplates = (): Promise<TemplateOption[]> =>
  db.recommendationTemplate.findMany({ where: { active: true }, orderBy: { title: 'asc' }, select: { id: true, title: true, text: true, specialist: true, due: true } })
