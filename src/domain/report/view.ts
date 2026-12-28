import { CONSTRUCTION_LABEL, DUE_LABEL, PROPERTY_LABEL, SEVERITY_LABEL, STAGE_LABEL } from '../labels'
import { formatDate } from '../time'
import { formatArea } from '../units'
import type { ReportFinding, ReportPhoto, ReportRoom, ReportSnapshot } from './types'

/** Wording and grouping shared by the PDF, the web page and the Word file, so they never disagree. */
export const TO_FILL = 'за попълване'
export const orToFill = (s: string) => s.trim() || TO_FILL
export const isShort = (s: ReportSnapshot) => s.packageLevel === 'basic'

export const reportTitle = 'Доклад от технически оглед'
export const reportSubtitle = (s: ReportSnapshot) => `${s.packageName} проверка на ${s.property.type === 'house' ? 'къща' : 'апартамент'} преди покупка`
/** "HC-2026-0001" or "HC-2026-0001 v2" */
export const reportLabel = (s: Pick<ReportSnapshot, 'number' | 'version'>) => (s.version > 1 ? `${s.number} v${s.version}` : s.number)
/** Printed on every page of a copy made before the approval. */
export const DRAFT_NOTE = 'Чернова, не е одобрена'
export const NO_RECOMMENDATION = 'липсва препоръка'
/** File name of a downloaded copy. */
export const fileName = (s: Pick<ReportSnapshot, 'number' | 'version'>, ext: string, draft = false) => `House-Check-${reportLabel(s).replace(' ', '-')}${draft ? '-чернова' : ''}.${ext}`

export function facts(s: ReportSnapshot): [string, string][] {
  const p = s.property
  const construction = p.construction && p.construction !== 'unknown' ? CONSTRUCTION_LABEL[p.construction as keyof typeof CONSTRUCTION_LABEL] : null
  const rows: [string, string | null][] = [
    ['Номер', reportLabel(s)],
    ['Пакет', s.packageName],
    ['Имот', [PROPERTY_LABEL[p.type], STAGE_LABEL[p.stage].toLowerCase(), construction?.replace(/^(?!ЕПК)./, (c) => c.toLowerCase()), p.floor != null && p.type === 'apartment' ? `етаж ${p.floor}` : null].filter(Boolean).join(', ')],
    ['Площ', p.areaDm2 != null ? formatArea(p.areaDm2) : null],
    ['Адрес', [p.city, p.district, p.address].filter((x) => x?.trim()).join(', ')],
    ['Дата на огледа', formatDate(new Date(s.inspectedAt))],
    ['Извършил огледа', s.engineerName],
    ['Издаден на', formatDate(new Date(s.issuedAt))],
    ['Причина за новата версия', s.version > 1 ? s.versionReason : null],
  ]
  return rows.filter((r): r is [string, string] => !!r[1])
}

const DUE_ORDER = ['before_signing', 'before_moving_in', 'within_month', 'at_renovation'] as const
export const NO_DUE = 'Без определен срок'
export function firstSteps(s: ReportSnapshot): { due: string; findings: ReportFinding[] }[] {
  return [...DUE_ORDER, null]
    .map((due) => ({ due: due ? DUE_LABEL[due] : NO_DUE, findings: s.findings.filter((f) => f.due === due && f.recommendation) }))
    .filter((g) => g.findings.length)
}
export function byRoom<T extends { room: string }>(rows: T[]): { room: string; rows: T[] }[] {
  const m = new Map<string, T[]>()
  for (const r of rows) m.set(r.room, [...(m.get(r.room) ?? []), r])
  return [...m].map(([room, list]) => ({ room, rows: list }))
}
/** One line per room and reason instead of dozens of rows. */
export function notCheckedGroups(s: ReportSnapshot): { room: string; reasons: { reason: string; items: string[] }[] }[] {
  return byRoom(s.notChecked).map((g) => {
    const m = new Map<string, string[]>()
    for (const r of g.rows) m.set(r.reason, [...(m.get(r.reason) ?? []), r.item])
    return { room: g.room, reasons: [...m].map(([reason, items]) => ({ reason, items })) }
  })
}
/** Label/value rows of one room in the full report. */
export function roomRows(r: ReportRoom): [string, string][] {
  const list = (label: string, items: string[]): [string, string][] => items.map((v, i) => [items.length > 1 ? `${label} ${i + 1}` : label, v])
  const pairs = (rows: { label: string; value: string }[]) => rows.map((o): [string, string] => [o.label, o.value])
  return [
    ...(r.dimensions ? [['Размери', r.dimensions] as [string, string]] : []), ...(r.area ? [['Площ по измереното', r.area] as [string, string]] : []),
    ...pairs(r.surfaces), ...list('Прозорец', r.windows), ...list('Врата', r.doors), ...pairs(r.outlets), ...pairs(r.other),
  ]
}
export const surface = (r: ReportRoom, label: string) => r.surfaces.find((x) => x.label === label)?.value ?? '–'
export const severityWord = (s: 'red' | 'yellow' | 'green') => SEVERITY_LABEL[s]
export const GREEN_MEANING = 'Зелено броим проверените помещения и раздели без червена или жълта констатация. Раздел с нещо непроверено не е зелен.'
/** Unmarked is never printed as „Не“. */
export const problemWord = (problem: boolean | null) => (problem === null ? 'Не е отбелязано' : problem ? 'Да' : 'Не')
export const inventoryRow = (i: ReportSnapshot['inventory'][number]) => [i.room, i.name, i.qty != null ? String(i.qty) : '–', i.mount ?? '–', i.condition ?? '–', i.works ?? '–', i.note ?? '']
export const INVENTORY_HEAD = ['Помещение', 'Предмет', 'Брой', 'Монтаж', 'Състояние', 'Работи', 'Бележка']
export const companyRows = (s: ReportSnapshot): [string, string][] => [
  ['Фирма', orToFill(s.company.name)], ['ЕИК', orToFill(s.company.uic)], ['Адрес', orToFill(s.company.address)], ['Телефон', orToFill(s.company.phone)], ['Имейл', orToFill(s.company.email)],
]
/** The same remark in several rooms is printed once. */
export function noteRows(s: ReportSnapshot): [string, string][] {
  const m = new Map<string, string[]>()
  for (const n of s.notes) m.set(n.text, [...(m.get(n.text) ?? []), n.room])
  return [...m].map(([text, rooms]) => [[...new Set(rooms)].join(', '), text])
}
/** Every picture printed in the report, once. */
export const photosOf = (s: ReportSnapshot): ReportPhoto[] => {
  const all = [...(s.plan ? [s.plan.photo] : []), ...s.findings.flatMap((f) => f.photos), ...s.measurements.flatMap((m) => (m.photo ? [m.photo] : []))]
  return [...new Map(all.map((p) => [p.id, p])).values()]
}
export const NOTES_INTRO = 'Отбелязано от инженера, без да е оценено като червено или жълто.'
export const NO_FINDINGS = 'Няма констатации с ниво Червено или Жълто.'
