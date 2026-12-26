import { NOT_CHECKED_LABEL } from '../labels'
import { formatInput, UNIT_LABEL, type InputUnit } from './number-input'
import { numberUnit, type AnswerValue, type Dims, type Item, type Room } from './types'

const dims = (d: Dims) => [d.length, d.width, d.height].filter((x) => x !== undefined).map((x) => (x === null ? '?' : formatInput(x, 'm'))).join(' × ')
const withProject = (fact: string, project: string | null) => (project ? `${fact || 'няма'} (по проект ${project})` : fact || 'няма')

/** One-line text of an answer, for summaries and the conflict dialog. */
export function formatAnswer(item: Item | undefined, v: AnswerValue | null | undefined, rooms: Room[] = []): string {
  if (!v) return 'Без отговор'
  const unit: InputUnit = item?.type === 'count' ? 'count' : numberUnit(item ?? { label: '' })
  const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : `${formatInput(n, unit)} ${UNIT_LABEL[unit]}`)
  switch (v.t) {
    case 'na': return 'Неприложимо'
    case 'not_checked': return `Не е проверено: ${v.reason === 'other' && v.detail ? v.detail : NOT_CHECKED_LABEL[v.reason]}`
    case 'check': return v.v === 'yes' ? 'Да' : v.v === 'no' ? 'Не' : (item?.extraAnswer ?? 'Друго')
    case 'count': return withProject([num(v.fact), ...Object.entries(v.split ?? {}).map(([k, n]) => `${k} ${n}`)].join(', '), num(v.project))
    case 'number': return withProject(num(v.fact), num(v.project))
    case 'dimensions': return withProject(`${dims(v.fact)} м`, v.project ? `${dims(v.project)} м` : null)
    case 'choice': return item?.type === 'room_ref' ? (rooms.find((r) => r.id === v.v)?.name ?? 'Махнато помещение') : v.v
    case 'multi': return v.v.join(', ')
    case 'text': return v.v
    case 'yesno': return v.v ? 'Да' : 'Не'
    case 'photo': return 'Снимка'
    case 'repeater':
      if (!v.entries.length) return 'Няма такива'
      return v.entries.map((e, i) => `${i + 1}) ${(item?.fields ?? []).filter((f) => e.fields[f.key]).map((f) => `${f.label}: ${formatAnswer(f, e.fields[f.key], rooms)}`).join('; ') || 'празно'}`).join(' ')
  }
}
