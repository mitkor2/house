import type { AnswerValue, Item, Room } from './types'
import { AnswerIndex, visibleFields, visibleScopes, type InspectionInput, type VisibleScope } from './visibility'

export type MissingItem = { scope: string; title: string; questionKey: string; label: string }

/** Free text, internal fields, inventories and extra photos are never demanded. */
export const isOptional = (item: Item) => item.internal || item.type === 'text' || item.type === 'photo' || item.type === 'auto' || item.affectsFindings === false || (item.type === 'photos' && !item.min)
  // Readings are only there when a device was used.
  || (item.type === 'repeater' && item.key === 'reading')

const has = (n: number | null | undefined) => n !== null && n !== undefined

/** An open terrace has no height to measure. */
const needsHeight = (input: InspectionInput, room: Room | null) => !(room && input.checklist.rooms[room.kind]?.skip?.includes('min_height'))

function filled(item: Item, v: AnswerValue | null | undefined, height = true): boolean {
  if (!v) return false
  switch (v.t) {
    case 'na': case 'not_checked': case 'check': case 'yesno': case 'photo': return true
    case 'count': case 'number': return has(v.fact)
    case 'dimensions': return has(v.fact.width) && (item.type === 'dimensions2' ? has(v.fact.height) : has(v.fact.length) && (!height || has(v.fact.height)))
    case 'choice': case 'text': return v.v.trim() !== ''
    case 'multi': return v.v.length > 0
    // An empty list is an explicit "none"; an untouched question has no value at all.
    case 'repeater': return true
  }
}

/** An opening without a door has nothing else to describe. */
export const hasNoDoor = (fields: Record<string, AnswerValue>) => Object.values(fields).some((f) => f.t === 'choice' && f.v.startsWith('Няма врата'))

/** Labels of the fields still empty in one repeater entry. */
export function missingFields(item: Item, fields: Record<string, AnswerValue>, input: Pick<InspectionInput, 'context' | 'rooms'>): string[] {
  const visible = visibleFields(item, fields, input)
  const noDoor = hasNoDoor(fields)
  return visible
    .filter((f) => !['text', 'photo', 'count', 'auto'].includes(f.type) && !(noDoor && f.type !== 'room_ref') && !filled(f, fields[f.key]))
    .map((f) => f.label)
}

function missingInItem(item: Item, scope: VisibleScope, value: AnswerValue | null | undefined, photos: number, input: InspectionInput): string[] {
  if (isOptional(item)) return []
  if (item.type === 'photos') return value?.t === 'na' || value?.t === 'not_checked' || photos >= item.min! ? [] : [`${item.label}: ${photos} от ${item.min}`]
  if (!filled(item, value, needsHeight(input, scope.room))) return [item.label]
  if (value?.t !== 'repeater') return []
  const open = value.entries.flatMap((e, i) => {
    const m = missingFields(item, e.fields, input)
    return m.length ? [`№ ${i + 1}: ${m.join(', ')}`] : []
  })
  return open.length ? [`${item.label} ${open.join('; ')}`] : []
}

/** Photos of a room, whichever question they were taken for. */
const photosIn = (scope: string, counts: Record<string, number>) =>
  Object.entries(counts).reduce((n, [k, c]) => (k.startsWith(`${scope}|`) ? n + c : n), 0)

/**
 * What is still open before submitting, in the order it is asked; at most one item per question.
 * photoCounts keys: `${scope}|${questionKey}` (kind 'photo', not removed).
 */
export function missing(input: InspectionInput, photoCounts: Record<string, number>): MissingItem[] {
  const index = new AnswerIndex(input.answers)
  return visibleScopes(input).flatMap((s) => {
    const photos = photosIn(s.scope, photoCounts)
    return s.groups.flatMap((g) => g.items.flatMap((item) =>
      missingInItem(item, s, index.get(s.scope, item.key)?.value, photos, input)
        .map((label) => ({ scope: s.scope, title: s.title, questionKey: item.key, label }))))
  })
}

/** Required questions answered / asked, per scope. */
export function progress(input: InspectionInput, photoCounts: Record<string, number>): Record<string, { done: number; total: number }> {
  const open = new Set(missing(input, photoCounts).map((m) => `${m.scope}|${m.questionKey}`))
  return Object.fromEntries(visibleScopes(input).map((s) => {
    const items = s.groups.flatMap((g) => g.items).filter((i) => !isOptional(i))
    return [s.scope, { total: items.length, done: items.filter((i) => !open.has(`${s.scope}|${i.key}`)).length }]
  }))
}
