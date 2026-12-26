import type { AnswerValue, Item, Severity } from '../checklist/types'
import { NOT_CHECKED_LABEL } from '../labels'
import { formatArea, formatCentimetres, formatMetres } from '../units'
import { numberUnit, type Room } from '../checklist/types'

const ORDER: Record<Severity, number> = { red: 0, yellow: 1, green: 2, info: 3 }
/** Red first, then yellow; inside a level in the order of the questionnaire. */
export const sortFindings = <T extends { severity: Severity; sortOrder: number; id: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))

/** Words the company never puts in front of a client (CLAUDE.md). */
export const FORBIDDEN_WORDS = /(?<!\p{L})(сертифициран\p{L}*|гарантираме|патентован\p{L}*)/iu

const ABBREVIATION = /(?:^|[\s(„"])(?:ул|гр|с|бул|кв|ж\.к|жк|инж|арх|бл|вх|ет|ап|т|чл|ал|напр|др|бр|пл)\.$/iu
/** Sentences as a reader counts them; „2,51 м“, „кв.м“ and „инж. Петров“ do not end one. */
export function countSentences(text: string): number {
  let n = 0
  for (const line of text.split(/\n+/)) {
    if (!/[\p{L}\d]/u.test(line)) continue
    n += 1
    for (const m of line.matchAll(/[.!?…]+[”“")]*\s+(?=[„"(]?[\p{Lu}\d])/gu))
      if (!ABBREVIATION.test(line.slice(0, m.index + 1))) n += 1
  }
  return n
}
export const SUMMARY_MAX_SENTENCES = 3

/** An answer as staff read it. */
export function formatAnswer(item: Item, v: AnswerValue | undefined, rooms: Pick<Room, 'id' | 'name'>[] = []): string {
  if (!v) return 'Без отговор'
  const unit = (n: number) => ({ m: formatMetres, cm: formatCentimetres, m2: formatArea })[numberUnit(item)](n)
  const pair = (fact: string | null, project: string | null) => [fact ?? 'не е въведено', project && `по проект ${project}`].filter(Boolean).join(', ')
  switch (v.t) {
    case 'na': return 'Неприложимо'
    case 'not_checked': return `Не е проверено: ${NOT_CHECKED_LABEL[v.reason].toLowerCase()}${v.detail ? ` (${v.detail})` : ''}`
    case 'check': return v.v === 'yes' ? 'Да' : v.v === 'no' ? 'Не' : (item.extraAnswer ?? 'Друго')
    case 'count': {
      const split = Object.entries(v.split ?? {})
      const total = v.fact ?? (split.length ? split.reduce((s, [, n]) => s + n, 0) : null)
      return pair(total === null ? null : `${total}${split.length ? ` (${split.map(([k, n]) => `${k}: ${n}`).join(', ')})` : ''}`, v.project == null ? null : String(v.project))
    }
    case 'number': return pair(v.fact === null ? null : unit(v.fact), v.project == null ? null : unit(v.project))
    case 'dimensions': {
      const dims = (d: typeof v.fact | undefined) => {
        const parts = (item.type === 'dimensions2' ? [d?.width, d?.height] : [d?.length, d?.width, d?.height]).map((n) => (n == null ? null : formatMetres(n)))
        return parts.every((p) => p === null) ? null : parts.map((p) => p ?? '?').join(' × ')
      }
      return pair(dims(v.fact), dims(v.project))
    }
    case 'choice': case 'text': return rooms.find((r) => r.id === v.v)?.name ?? v.v
    case 'multi': return v.v.join(', ') || 'Нищо не е избрано'
    case 'yesno': return v.v ? 'Да' : 'Не'
    case 'photo': return 'Снимка'
    case 'repeater':
      if (!v.entries.length) return 'Няма'
      return v.entries.map((e, n) => `${n + 1}. ${(item.fields ?? []).filter((f) => e.fields[f.key]).map((f) => `${f.label}: ${formatAnswer(f, e.fields[f.key], rooms)}`).join('; ')}`).join('\n')
  }
}
