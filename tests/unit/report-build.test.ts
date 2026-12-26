import { describe, expect, it } from 'vitest'
import type { AnswerValue } from '@/domain/checklist/types'
import { buildReport, canonicalJson, UNMARKED } from '@/domain/report/build'
import { exampleFindings, exampleInput, exampleReport, exampleRooms, ROOM } from '../helpers/report-example'
import { leaks } from '../helpers/report-seed'

const flat = (s: ReturnType<typeof buildReport>) => s.ok.flatMap((o) => o.items)
const withAnswers = (answers: Record<string, AnswerValue | null>, over: Parameters<typeof exampleInput>[1] = {}) => exampleReport({ input: exampleInput('detailed', { ...over, answers }) })

describe('report: nothing is invented', () => {
  const s = buildReport(exampleReport())
  it('states unchecked earthing as unchecked, never as fine', () => {
    expect(s.notChecked).toContainEqual({ room: 'Табла и електромер', item: 'Защитно заземяване (PE): изведено до таблото', reason: 'Няма уред' })
    expect(flat(s).some((t) => t.includes('заземяване'))).toBe(false)
    expect(s.greenScopes).not.toContain('Табла и електромер')
  })
  it('lists an unanswered visible question', () => {
    const r = buildReport(withAnswers({ [`${ROOM.bath}|floor_slope`]: null, [`${ROOM.bed1}|window`]: null }))
    expect(r.notChecked).toContainEqual({ room: 'Баня с тоалетна', item: 'Наклон на пода към сифона', reason: UNMARKED })
    expect(r.notChecked).toContainEqual({ room: 'Спалня 1', item: 'Прозорец / балконска врата', reason: UNMARKED })
    expect(r.greenScopes).not.toContain('Спалня 1')
  })
  it('an empty inspection has nothing fine and nothing green', () => {
    const input = exampleInput()
    const r = buildReport(exampleReport({ input: { ...input, answers: [] }, findings: [] }))
    expect(r.ok).toEqual([])
    expect(r.greenScopes).toEqual([])
    expect(r.notChecked.length).toBeGreaterThan(80)
  })
  it('missing plan, other packages, unapproved questions and the roof are stated', () => {
    expect(s.notChecked).toContainEqual({ room: 'Общо за имота', item: 'Сравнение на размери и брой с проекта', reason: 'Няма чертеж' })
    const out = s.outOfScope.join('\n')
    for (const w of ['мухъл', 'плочки и фуги', 'измервания с уред', 'общи части', 'мазе / склад', 'Покривът']) expect(out).toContain(w)
    expect(JSON.stringify(s.ok)).not.toContain('мухъл')
  })
  it('names the package a question starts from, when the admin raised it (D9)', () => {
    const input = exampleInput('basic')
    for (const i of input.checklist.general.flatMap((s) => s.items)) if (i.key === 'lift') i.minPackage = 'detailed'
    const out = buildReport(exampleReport({ input })).outOfScope
    const lift = out.filter((t) => t.toLowerCase().includes('асансьор'))
    expect(lift).toHaveLength(1)
    expect(lift[0]).toMatch(/^Влизат от пакет „Детайлна“ нагоре и не са проверени: /)
    expect(out.find((t) => t.startsWith('Влизат само в пакет „Цялостна“'))).toContain('мазе / склад')
  })
  it('half a size, an unmarked reading and one failed field of a window are all stated', () => {
    const half = buildReport(withAnswers({ 'general|entry_size': { t: 'dimensions', fact: { width: 900, height: null } } }))
    expect(half.notChecked).toContainEqual({ room: 'Входна врата', item: 'Светъл отвор: височина', reason: UNMARKED })
    expect(half.greenScopes).not.toContain('Входна врата')

    const input = exampleInput('detailed', { answers: {
      [`${ROOM.bed1}|window`]: { t: 'repeater', entries: [{ id: 'w1', fields: { works: { t: 'check', v: 'no' }, shutter: { t: 'choice', v: 'Ръчни' }, shutter_ok: { t: 'check', v: 'no' } } }] },
      'general|door': { t: 'repeater', entries: [{ id: 'd1', fields: { to: { t: 'choice', v: ROOM.bed1 }, material: { t: 'choice', v: 'Няма врата / свод' } } }] },
    } })
    for (const i of input.checklist.blocks.measure!.items) i.approved = true
    input.answers.push({ scope: ROOM.bed1, questionKey: 'reading', value: { t: 'repeater', entries: [{ id: 'r1', fields: { place: { t: 'text', v: 'Стена' } } }] } })
    // The shutters were reported, the suggestion about the window itself was dismissed.
    const shutters = { ...exampleFindings[0]!, scope: ROOM.bed1, questionKey: 'window', ruleKey: null, entryId: 'w1', dedupeKey: `${ROOM.bed1}|window.shutter_ok|answer|w1`, photoIds: [] }
    const r = buildReport(exampleReport({ input, findings: [shutters, { ...shutters, dedupeKey: `${ROOM.bed1}|window.works|answer|w1`, active: false }] }))
    expect(r.measurements.map((m) => m.problem)).toEqual([null])
    const remarks = r.notes.filter((n) => n.room === 'Спалня 1').map((n) => n.text)
    expect(remarks.filter((t) => t.includes('отваря се и затваря нормално'))).toHaveLength(1)
    expect(remarks.some((t) => t.includes('щорите работят'))).toBe(false)
    // An opening without a door has no size, state or trim to check.
    expect(r.notChecked.some((n) => n.item.startsWith('Врата към Спалня 1'))).toBe(false)
  })
  it('writing down the kind of heating is not a check and makes nothing green', () => {
    const r = buildReport(withAnswers({ 'general|heating': { t: 'multi', v: ['Климатици'] } }))
    expect(r.notChecked.some((n) => n.room === 'Отопление')).toBe(false)
    expect(r.greenScopes).not.toContain('Отопление')
    expect(r.greenScopes).toContain('Входна врата')
  })
  it('a house names its unapproved outside parts (D12)', () => {
    const r = buildReport(exampleReport({ input: exampleInput('full', { context: { propertyType: 'house' } }) }))
    const line = r.outOfScope.find((t) => t.startsWith('Къща: отвън и покрив'))
    for (const w of ['покривно покритие', 'фасада', 'цокъл и основи']) expect(line).toContain(w)
    expect(r.outOfScope.some((t) => t.includes('Цялостна'))).toBe(false)
  })
  it('a "no" is never lost: without a finding it stays as a remark and blocks green', () => {
    const r = buildReport({ ...withAnswers({ 'general|entry_ok': { t: 'check', v: 'no' } }) })
    expect(r.notes).toContainEqual({ room: 'Входна врата', text: 'Без повреди, прилепва и се отваря свободно: отбелязано е „Не“.' })
    expect(flat(r)).not.toContain('Без повреди, прилепва и се отваря свободно')
    expect(r.greenScopes).not.toContain('Входна врата')
  })
  it('a compromised surface without a finding is remarked and not green', () => {
    const r = buildReport({ ...withAnswers({ [`${ROOM.corridor}|walls`]: { t: 'choice', v: 'Компрометирано' } }) })
    expect(r.notes).toContainEqual({ room: 'Коридор', text: 'Стени: отбелязано е „Компрометирано“.' })
    expect(r.greenScopes).not.toContain('Коридор')
  })
  it('"needs a further check" without a finding is unchecked, "free parking" is information', () => {
    const r = buildReport(withAnswers({ 'general|pe': { t: 'check', v: 'extra' } }))
    expect(r.notChecked).toContainEqual(expect.objectContaining({ reason: 'Изисква допълнителна проверка' }))
    expect(r.rooms[0]!.other).toContainEqual({ label: 'Паркомясто / гараж: отговаря на договора', value: 'Свободно паркиране' })
  })
  it('"not applicable" disappears everywhere', () => {
    const r = JSON.stringify(buildReport(withAnswers({ [`${ROOM.bath}|boiler_place`]: { t: 'na' } })))
    expect(r).not.toContain('Бойлер: място и носеща стена')
  })
  it('a repeater row reports its own gaps', () => {
    const id = '00000000-0000-4000-8000-000000000999'
    const r = buildReport(withAnswers({ [`${ROOM.bed2}|window`]: { t: 'repeater', entries: [{ id, fields: { width: { t: 'number', fact: 1000 }, works: { t: 'not_checked', reason: 'no_access' } } }] } }))
    expect(r.notChecked).toContainEqual({ room: 'Спалня 2', item: 'Прозорец / балконска врата: отваря се и затваря нормално', reason: 'Няма достъп' })
    expect(r.notChecked.find((x) => x.room === 'Спалня 2' && x.reason === UNMARKED)?.item).toContain('височина')
  })
  it('a hidden answer does not enter the report', () => {
    const input = exampleInput('detailed', { answers: { 'general|heating': { t: 'multi', v: ['Климатици'] } } })
    input.answers.push({ scope: 'general', questionKey: 'tec_access', value: { t: 'check', v: 'yes' } })
    expect(JSON.stringify(buildReport(exampleReport({ input })))).not.toContain('ТЕЦ')
  })
})

describe('report: findings', () => {
  const s = buildReport(exampleReport())
  it('red first, then yellow, numbered 1..n, inactive left out, information kept apart', () => {
    expect(s.findings.map((f) => [f.number, f.severity])).toEqual([[1, 'red'], [2, 'yellow'], [3, 'yellow'], [4, 'yellow'], [5, 'yellow']])
    expect(s.counts).toEqual({ red: 1, yellow: 4, green: s.greenScopes.length })
    expect(JSON.stringify(s)).not.toContain('ОТПАДНАЛА')
    expect(s.notes.some((n) => n.room === 'Коридор' && n.text.includes('2,51 м'))).toBe(true)
  })
  it('is deterministic whatever the row order, and survives key reordering', () => {
    const again = buildReport(exampleReport({ findings: [...exampleFindings].reverse() }))
    expect(canonicalJson(again)).toBe(canonicalJson(s))
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [1] } })).toBe('{"a":{"c":[1]},"b":1}')
  })
  it('quotes a norm only when it is confirmed', () => {
    expect(s.findings[0]!.norm).toBeNull()
    const b = exampleReport()
    b.input.checklist.rules.find((r) => r.key === 'railing_height')!.confirmed = true
    expect(buildReport(b).findings[0]!.norm).toBe('Наредба № 7/2003, чл. 90')
  })
  it('a question with a finding is not listed as fine and its room is not green', () => {
    const rail = { ...exampleFindings[1]!, questionKey: 'railing_ok', dedupeKey: 'x' }
    const r = buildReport(exampleReport({ findings: [rail] }))
    expect(flat(r).some((t) => t.startsWith('Парапет: здраво закрепен'))).toBe(false)
    expect(r.greenScopes).not.toContain('Тераса')
  })
  it('a door finding belongs to the room the door leads to', () => {
    const f = { ...exampleFindings[0]!, scope: 'general', questionKey: 'door', entryId: '00000000-0000-4000-8000-000000000111', dedupeKey: 'door' }
    const r = buildReport(exampleReport({ findings: [f] }))
    expect(r.findings[0]!.room).toBe('Спалня 1')
    expect(r.greenScopes).not.toContain('Спалня 1')
    expect(r.greenScopes).not.toContain('Врати по помещения')
  })
  it('draws a plan only with a picture and points', () => {
    expect(s.plan?.points).toHaveLength(4)
    expect(buildReport(exampleReport({ planPhotoId: null })).plan).toBeNull()
    expect(buildReport(exampleReport({ findings: exampleFindings.map((f) => ({ ...f, planX: null })) })).plan).toBeNull()
  })
})

describe('report: rooms', () => {
  it('two bedrooms: no third one anywhere; equal names are told apart', () => {
    const s = buildReport(exampleReport())
    expect(s.rooms.filter((r) => r.kind === 'bedroom').map((r) => r.name)).toEqual(['Спалня 1', 'Спалня 2'])
    expect(JSON.stringify(s)).not.toContain('Спалня 3')
    const same = buildReport(exampleReport({ input: exampleInput('detailed', { rooms: exampleRooms.map((r) => (r.kind === 'bedroom' ? { ...r, name: 'Спалня' } : r)) }) }))
    expect(same.rooms.filter((r) => r.kind === 'bedroom').map((r) => r.name)).toEqual(['Спалня (1)', 'Спалня (2)'])
  })
  it('formats integer sizes and areas', () => {
    const r = buildReport(exampleReport()).rooms.find((x) => x.name === 'Спалня 1')!
    expect(r.dimensions).toBe('4,15 × 3,20 × 2,51 м')
    expect(r.area).toBe('13,28 кв.м')
  })
  it('internal questions and notes stay out', () => expect(leaks(JSON.stringify(buildReport(exampleReport())))).toEqual([]))
})
