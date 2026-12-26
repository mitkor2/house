import type { AnswerValue, Item } from './types'
import { AnswerIndex, visibleScopes, type InspectionInput } from './visibility'

export type MissingItem = { scope: string; title: string; questionKey: string; label: string }

const OPTIONAL = new Set(['text', 'auto', 'photo'])
function answered(item: Item, v: AnswerValue | undefined): boolean {
  if (!v) return false
  if (v.t === 'na' || v.t === 'not_checked') return true
  if (v.t === 'count') return v.fact !== null || Object.keys(v.split ?? {}).length > 0
  if (v.t === 'number') return v.fact !== null
  if (v.t === 'multi') return v.v.length > 0
  if (v.t === 'dimensions') return v.fact.width != null && v.fact.height != null && (item.type === 'dimensions2' || v.fact.length != null)
  return true
}
/** Visible required questions without an answer. photoCounts keys: `${scope}|${questionKey}`. */
export function missing(input: InspectionInput, photoCounts: Record<string, number>): MissingItem[] {
  const index = new AnswerIndex(input.answers)
  return visibleScopes(input).flatMap(({ scope, title, groups }) =>
    groups.flatMap((g) => g.items).filter((i) => {
      if (OPTIONAL.has(i.type) || i.internal || i.affectsFindings === false || i.key === 'reading') return false
      const v = index.get(scope, i.key)?.value
      return i.type === 'photos' ? !answered(i, v) && (photoCounts[`${scope}|${i.key}`] ?? 0) < (i.min ?? 1) : !answered(i, v)
    }).map((i) => ({ scope, title, questionKey: i.key, label: i.label })))
}
