import type { AnswerRecord, AnswerValue, Dims, Item, Room, RuleDef, Severity } from '../checklist/types'
import { AnswerIndex, visibleFields, visibleScopes } from '../checklist/visibility'
import { formatArea, formatCentimetres, formatMetres } from '../units'
import { labelHead, phraseForNo } from './phrases'
import type { InspectionInput, SuggestedFinding } from './types'

/** Only this extra answer is a defect; any other („Свободно паркиране“) is information. */
export const NEEDS_FURTHER_CHECK = 'Изисква допълнителна проверка'
/** DECISIONS D15: the level of this rule cannot be lowered. */
export const LOCKED_RED_RULES: readonly string[] = ['railing_height']

type Draft = { title: string; observed: string; measurement?: string; severity?: Severity; entryId?: string }
type Ctx = {
  item: Item
  value: AnswerValue
  room: Room | null
  rule: RuleDef
  input: InspectionInput
  /** Answer of a visible question in the same scope. */
  sibling: (key: string) => AnswerRecord | undefined
  isAsked: (key: string) => boolean
}
type Rule = (c: Ctx) => Draft[]

const param = (r: RuleDef, name: string) => r.params?.[name]
const numberFact = (v: AnswerValue) => (v.t === 'number' ? v.fact : null)

/** Strict: exactly at the limit is fine. */
const below = (title: (limit: string) => string, what: string, unit: (n: number) => string, name = 'minMm'): Rule => ({ value, rule, input }) => {
  const fact = numberFact(value)
  const min = param(rule, name)
  if (fact === null || min === undefined || fact >= min) return []
  return [{ title: title(unit(min)), observed: `${what} е ${unit(fact)}. Ориентирът е поне ${unit(min)}.${newBuildOnly(rule, input)}`, measurement: unit(fact) }]
}
const newBuildOnly = (rule: RuleDef, input: InspectionInput) =>
  typeof rule.severity === 'object' && input.context.stage === 'old' ? ' Той се отнася за нови сгради, затова тук е само информация.' : ''

const DIM_LABEL = { length: 'Дължина', width: 'Широчина', height: 'Височина' } as const
const DIMS = ['length', 'width', 'height'] as const

const windowParam: Record<string, string> = { living: 'living', kitchen_living: 'living', bedroom: 'bedroom', kitchen: 'kitchen' }
/**
 * True when windows / floor < ratio, in exact integers. The checklist stores 1/6 and 1/7 as rounded decimals
 * (0.1667, 0.1429); a value that is 1/n rounded to four digits is read as exactly 1/n, so a floor of exactly
 * six window areas is not a finding. Any other value is compared as ten-thousandths.
 */
export function ratioBelow(windowMm2: bigint, floorMm2: bigint, ratio: number): boolean {
  const scaled = Math.round(ratio * 10_000)
  const n = Math.round(10_000 / scaled)
  return Math.round(10_000 / n) === scaled ? windowMm2 * BigInt(n) < floorMm2 : windowMm2 * 10_000n < floorMm2 * BigInt(scaled)
}
const mm2ToArea = (mm2: bigint) => formatArea(Number((mm2 + 5_000n) / 10_000n))

const RULES: Record<string, Rule> = {
  size_tolerance: ({ value, rule }) => {
    const tolerance = param(rule, 'toleranceMm')
    if (value.t !== 'dimensions' || tolerance === undefined) return []
    const off = DIMS.flatMap((k) => {
      const fact = value.fact[k]
      const project = value.project?.[k]
      if (fact == null || project == null || Math.abs(fact - project) <= tolerance) return []
      return [{ label: DIM_LABEL[k], fact, project }]
    })
    if (!off.length) return []
    return [{
      title: 'Размер, различен от проекта',
      observed: off.map((d) => `${d.label}: ${formatMetres(d.fact)} при ${formatMetres(d.project)} по проект, разлика ${formatCentimetres(Math.abs(d.fact - d.project))}.`).join(' '),
      measurement: off.map((d) => `${d.label.toLowerCase()} ${formatMetres(d.fact)} (проект ${formatMetres(d.project)})`).join(', '),
    }]
  },
  count_mismatch: ({ item, value }) => {
    if (value.t !== 'count') return []
    const parts = Object.entries(value.split ?? {})
    const fact = value.fact ?? (parts.length ? parts.reduce((s, [, n]) => s + n, 0) : null)
    const { project } = value
    if (fact === null || project == null || fact === project) return []
    const what = labelHead(item.label)
    const split = parts.length ? ` (${parts.map(([k, n]) => `${k}: ${n}`).join(', ')})` : ''
    return [{
      title: `${what}: броят се различава от проекта`,
      observed: `${what}: установени са ${fact}${split}, по проект са ${project}.`,
      measurement: `${fact} бр. (проект ${project} бр.)`,
    }]
  },
  area_tolerance: ({ value, rule }) => {
    const m2 = param(rule, 'toleranceM2')
    if (value.t !== 'number' || value.fact === null || value.project == null || m2 === undefined) return []
    const diff = Math.abs(value.fact - value.project)
    if (diff <= Math.round(m2 * 100)) return []
    return [{
      title: 'Площта се различава от документа',
      observed: `Измерената площ е ${formatArea(value.fact)}, по документ е ${formatArea(value.project)}. Разликата е ${formatArea(diff)}.`,
      measurement: `${formatArea(value.fact)} (документ ${formatArea(value.project)})`,
    }]
  },
  min_height: (c) => {
    const height = c.value.t === 'dimensions' ? (c.value.fact.height ?? null) : null
    return below((l) => `Светла височина под ${l}`, 'Измерената светла височина', formatMetres)({ ...c, value: { t: 'number', fact: height } })
  },
  corridor_width: below((l) => `Коридор, по-тесен от ${l}`, 'Най-тясното измерено място', formatMetres),
  entry_width: below((l) => `Входно преддверие, по-тясно от ${l}`, 'Измерената ширина на входното преддверие', formatMetres),
  wc_axis: below((l) => `Тоалетната чиния е на по-малко от ${l} от стената`, 'Разстоянието от оста на чинията до най-близката стена', formatMetres),
  wc_front: below((l) => `По-малко от ${l} свободно място пред чинията`, 'Свободното място пред чинията', formatMetres),
  entry_door_min: ({ value, rule }) => {
    const [w, h] = [param(rule, 'minWidthMm'), param(rule, 'minHeightMm')]
    if (value.t !== 'dimensions' || w === undefined || h === undefined) return []
    const { width, height }: Dims = value.fact
    const low = [
      width != null && width < w ? `ширина ${formatMetres(width)} при ориентир ${formatMetres(w)}` : null,
      height != null && height < h ? `височина ${formatMetres(height)} при ориентир ${formatMetres(h)}` : null,
    ].filter((x) => x !== null)
    if (!low.length) return []
    return [{ title: 'Светлият отвор на входната врата е под ориентира', observed: `Измерено: ${low.join(', ')}.`, measurement: low.map((x) => x.split(' при ')[0]).join(', ') }]
  },
  railing_height: (c) => {
    const high = c.input.context.above20m
    const place = high ? 'над кота 20 м' : 'до кота 20 м'
    return below((l) => `Парапет под ${l}`, `Измерената височина на парапета ${place}`, formatMetres, high ? 'minMmAbove20m' : 'minMm')(c)
  },
  railing_gap: ({ value, rule }) => {
    const fact = numberFact(value)
    const max = param(rule, 'maxMm')
    if (fact === null || max === undefined || fact <= max) return []
    return [{
      title: `Отстояние в парапета над ${formatCentimetres(max)}`,
      observed: `Измереното отстояние между вертикалните елементи е ${formatCentimetres(fact)}. Ориентирът е до ${formatCentimetres(max)}.`,
      measurement: formatCentimetres(fact),
    }]
  },
  /** Needs every window measured: a partial sum would report too little light. */
  window_area_ratio: ({ value, rule, room, sibling }) => {
    const ratio = param(rule, windowParam[room?.kind ?? ''] ?? '')
    const size = sibling('room_size')?.value
    if (ratio === undefined || value.t !== 'repeater' || !value.entries.length || size?.t !== 'dimensions' || !size.fact.length || !size.fact.width) return []
    let windows = 0n
    for (const e of value.entries) {
      const [w, h] = ['width', 'height'].map((k) => (e.fields[k] ? numberFact(e.fields[k]) : null))
      if (!w || !h) return []
      windows += BigInt(w) * BigInt(h)
    }
    const floor = BigInt(size.fact.length) * BigInt(size.fact.width)
    if (!ratioBelow(windows, floor, ratio)) return []
    return [{
      title: 'Малка площ на прозорците спрямо пода',
      observed: `Прозорците са общо ${mm2ToArea(windows)} при под ${mm2ToArea(floor)}. Ориентирът е поне 1/${Math.round(1 / ratio)} от площта на пода.`,
      measurement: `прозорци ${mm2ToArea(windows)}, под ${mm2ToArea(floor)}`,
    }]
  },
  /** Replaces the plain „Не“ finding, so one wet room gives one finding. Never lowers to nothing: no vent is at least yellow. */
  no_vent_no_window: ({ item, value, sibling, isAsked }) => {
    if (value.t !== 'check' || value.v !== 'no') return []
    const [title, observed] = phraseForNo(item.label)
    const windows = sibling('window')?.value
    const mild = item.severity ?? 'yellow'
    if (windows?.t === 'repeater' && windows.entries.length) return [{ title, observed: `${observed} Помещението има прозорец.`, severity: mild }]
    // Unanswered is unknown, never "no window".
    if (!windows || windows.t === 'not_checked' || !isAsked('window'))
      return [{ title, observed: `${observed} Не е проверено дали има прозорец.`, severity: mild }]
    return [{ title: 'Мокро помещение без прозорец и без работеща вентилация', observed: `${observed} В помещението няма прозорец.` }]
  },
  bad_condition: ({ item, value, input }) => {
    const bad = input.checklist.conditionScale[0]!
    if (value.t === 'choice') {
      if (value.v !== bad) return []
      return [{ title: `${item.label}: състояние „${bad}“`, observed: `Състоянието е отбелязано като „${bad}“ (${item.label.toLowerCase()}).` }]
    }
    if (value.t !== 'repeater') return []
    return value.entries.flatMap((e, n): Draft[] => {
      const off = visibleFields(item, e.fields, input).filter((f) => { const v = e.fields[f.key]; return v?.t === 'choice' && v.v === bad })
      if (!off.length) return []
      const name = entryName(item, e.fields, n, input)
      return [{ entryId: e.id, title: `${name}: състояние „${bad}“`, observed: `${name}. Отбелязано като „${bad}“: ${off.map((f) => f.label.toLowerCase()).join(', ')}.` }]
    })
  },
  reading_problem: ({ item, value, input }) =>
    value.t !== 'repeater' ? [] : value.entries.flatMap((e): Draft[] => {
      const shown = new Set(visibleFields(item, e.fields, input).map((f) => f.key))
      const text = (k: string) => { const v = shown.has(k) ? e.fields[k] : undefined; return v?.t === 'text' || v?.t === 'choice' ? v.v.trim() : '' }
      const problem = shown.has('problem') ? e.fields.problem : undefined
      if (problem?.t !== 'yesno' || !problem.v) return []
      const reading = [text('value'), text('unit')].filter(Boolean).join(' ')
      const where = text('place')
      return [{
        entryId: e.id,
        title: `${text('device') || 'Измерване с уред'}: показанието сочи проблем`,
        observed: `${where ? `${where}: ` : ''}${reading ? `показание ${reading}, ` : ''}отбелязано от инженера като проблем.`.replace(/^./, (ch) => ch.toUpperCase()),
        measurement: reading || undefined,
      }]
    }),
}

/** „Врата 2 (Спалня 1)“, „Прозорец / балконска врата 1 (1,20 × 1,40 м)“ */
function entryName(item: Item, fields: Record<string, AnswerValue>, index: number, input: InspectionInput): string {
  const to = fields.to
  const target = to && (to.t === 'choice' || to.t === 'text') ? to.v : null
  const w = fields.width && numberFact(fields.width)
  const h = fields.height && numberFact(fields.height)
  const extra = target
    ? (input.rooms.find((r) => r.id === target)?.name ?? (target === 'general' || /^[0-9a-f-]{36}$/.test(target) ? null : target))
    : w && h ? `${formatMetres(w).replace(' м', '')} × ${formatMetres(h)}` : null
  return `${item.label} ${index + 1}${extra ? ` (${extra})` : ''}`
}

const severityOf = (r: RuleDef, stage: 'old' | 'new'): Severity => (typeof r.severity === 'string' ? r.severity : r.severity[stage])

/** Pure: (answers, property, parameters) -> suggested findings, in the order of the questionnaire. */
export function suggestFindings(input: InspectionInput): SuggestedFinding[] {
  const index = new AnswerIndex(input.answers)
  const rules = new Map(input.checklist.rules.map((r) => [r.key, r]))
  const out: SuggestedFinding[] = []

  for (const { scope, room, groups } of visibleScopes(input)) {
    const items = groups.flatMap((g) => g.items)
    const asked = new Set(items.map((i) => i.key))
    const skip = (room && input.checklist.rooms[room.kind]?.skip) ?? []

    for (const item of items) {
      const value = index.get(scope, item.key)?.value
      if (!value || value.t === 'na' || value.t === 'not_checked' || item.affectsFindings === false || item.internal) continue
      const applied = (item.rules ?? []).filter((k) => rules.has(k) && RULES[k] && !skip.includes(k))

      if (value.t === 'check' && !(value.v === 'no' && applied.includes('no_vent_no_window'))) {
        const f = fromCheck(item, value.v)
        if (f) out.push(answerFinding(scope, item.key, item.key, null, f))
      }
      if (value.t === 'repeater')
        value.entries.forEach((e, n) => {
          for (const field of visibleFields(item, e.fields, input)) {
            const v = e.fields[field.key]
            const f = v?.t === 'check' ? fromCheck(field, v.v) : null
            if (f) out.push(answerFinding(scope, item.key, `${item.key}.${field.key}`, e.id, { ...f, observed: `${entryName(item, e.fields, n, input)}: ${f.observed.charAt(0).toLowerCase()}${f.observed.slice(1)}` }))
          }
        })
      for (const key of applied) {
        const rule = rules.get(key)!
        const drafts = RULES[key]!({
          item, value, room, rule, input,
          sibling: (k) => (asked.has(k) ? index.get(scope, k) : undefined),
          isAsked: (k) => asked.has(k),
        })
        for (const d of drafts)
          out.push({
            dedupeKey: `${scope}|${item.key}|${key}${d.entryId ? `|${d.entryId}` : ''}`,
            scope, questionKey: item.key, ruleKey: key, entryId: d.entryId ?? null, source: 'rule',
            title: d.title, observed: d.observed, measurement: d.measurement ?? null,
            severity: d.severity ?? severityOf(rule, input.context.stage),
            norm: rule.confirmed ? (rule.norm ?? null) : null,
          })
      }
    }
  }
  return out
}

function fromCheck(item: Item, v: 'yes' | 'no' | 'extra'): (Draft & { severity: Severity }) | null {
  if (v === 'yes') return null
  if (v === 'extra') {
    if (!item.extraAnswer) return null
    const head = labelHead(item.label)
    return {
      title: `${head}: ${item.extraAnswer.charAt(0).toLowerCase()}${item.extraAnswer.slice(1)}`,
      observed: `Отбелязано при огледа: „${item.extraAnswer}“.`,
      severity: item.extraAnswer === NEEDS_FURTHER_CHECK ? 'yellow' : 'info',
    }
  }
  const [title, observed] = phraseForNo(item.label)
  return { title, observed, severity: item.onNo === 'finding' ? (item.severity ?? 'yellow') : 'info' }
}
/** `path` is the question key, or question.field inside a repeater row; it keeps two failed fields of one row apart. */
function answerFinding(scope: string, questionKey: string, path: string, entryId: string | null, f: Draft & { severity: Severity }): SuggestedFinding {
  return {
    dedupeKey: `${scope}|${path}|answer${entryId ? `|${entryId}` : ''}`,
    scope, questionKey, ruleKey: null, entryId, source: 'answer',
    title: f.title, observed: f.observed, measurement: null, severity: f.severity, norm: null,
  }
}
