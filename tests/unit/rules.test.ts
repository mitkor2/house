import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missing } from '@/domain/checklist/completeness'
import { parseChecklist } from '@/domain/checklist/schema'
import type { AnswerRecord, AnswerValue, Checklist, InspectionContext, Item, Room } from '@/domain/checklist/types'
import { visibleScopes, type InspectionInput } from '@/domain/checklist/visibility'
import { ratioBelow, suggestFindings } from '@/domain/rules'
import { NO_PHRASES } from '@/domain/rules/phrases'

const load = (): Checklist => parseChecklist(JSON.parse(readFileSync('checklist.json', 'utf8')))
const checklist = load()
const context: InspectionContext = { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: false, hasGas: false, hasPlan: false }
/** The home of the mandatory table: two bedrooms, joined kitchen and living room, bath with toilet, separate toilet, one terrace. */
const rooms: Room[] = [['cor', 'corridor'], ['kl', 'kitchen_living'], ['b1', 'bedroom'], ['b2', 'bedroom'], ['bt', 'bath_toilet'], ['t', 'toilet'], ['ter', 'terrace']]
  .map(([id, kind], sortOrder) => ({ id: id!, kind: kind!, name: `${checklist.rooms[kind!]!.title} ${id}`, sortOrder }))

type A = [scope: string, key: string, value: AnswerValue]
const input = (answers: A[], over: Partial<InspectionContext> = {}, extra: Partial<InspectionInput> = {}): InspectionInput => ({
  checklist, context: { ...context, ...over }, packageLevel: 'detailed', rooms,
  answers: answers.map(([scope, questionKey, value]): AnswerRecord => ({ scope, questionKey, value })), ...extra,
})
const run = (...a: Parameters<typeof input>) => suggestFindings(input(...a))
const brief = (f: ReturnType<typeof suggestFindings>) => f.map((x) => [x.ruleKey ?? 'answer', x.severity])
const no: AnswerValue = { t: 'check', v: 'no' }
const yes: AnswerValue = { t: 'check', v: 'yes' }
const size = (height: number, project?: number): AnswerValue => ({ t: 'dimensions', fact: { length: 4000, width: 3000, height }, project: project ? { height: project } : undefined })
const num = (fact: number | null, project?: number): AnswerValue => ({ t: 'number', fact, project })
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const windows = (...list: [w: number | null, h: number | null, extra?: Record<string, AnswerValue>][]): AnswerValue => ({
  t: 'repeater', entries: list.map(([w, h, extra], n) => ({ id: uuid(n), fields: { width: num(w), height: num(h), ...extra } })),
})
const NEW = { stage: 'new' } as const

describe('mandatory table (section 12)', () => {
  it('height 2,51 m, old building: information, not a defect', () => expect(brief(run([['b1', 'room_size', size(2510)]]))).toEqual([['min_height', 'info']]))
  it('height 2,51 m, new building: yellow', () => expect(brief(run([['b1', 'room_size', size(2510)]], NEW))).toEqual([['min_height', 'yellow']]))
  it('project 2,62 m, actual 2,60 m: exactly at the tolerance, no finding', () => expect(run([['b1', 'room_size', size(2600, 2620)]], NEW)).toEqual([]))
  it('project 2,63 m, actual 2,60 m: yellow', () => expect(brief(run([['b1', 'room_size', size(2600, 2630)]], NEW))).toEqual([['size_tolerance', 'yellow']]))
  it('corridor 0,88 m: information in an old building, yellow in a new one', () => {
    expect(brief(run([['cor', 'narrowest', num(880)]]))).toEqual([['corridor_width', 'info']])
    expect(brief(run([['cor', 'narrowest', num(880)]], NEW))).toEqual([['corridor_width', 'yellow']])
  })
  it('railing 1,48 m: no finding', () => {
    for (const above20m of [false, true]) expect(run([['ter', 'railing_h', num(1480)]], { above20m })).toEqual([])
  })
  it('railing 1,10 m: nothing below 20 m, red above 20 m', () => {
    expect(run([['ter', 'railing_h', num(1100)]])).toEqual([])
    expect(brief(run([['ter', 'railing_h', num(1100)]], { above20m: true }))).toEqual([['railing_height', 'red']])
  })
  it('railing below the norm is red in an old building too', () => expect(brief(run([['ter', 'railing_h', num(1049)]]))).toEqual([['railing_height', 'red']]))
  it('railing gap 12 cm: red', () => {
    const [f, ...rest] = run([['ter', 'railing_gap', num(120)]])
    expect(rest).toEqual([])
    expect(f).toMatchObject({ ruleKey: 'railing_gap', severity: 'red', measurement: '12 см' })
    expect(run([['ter', 'railing_gap', num(100)]])).toEqual([])
  })
  it('bathroom without a window, ventilation „Не“: one red finding', () => {
    for (const w of [[['bt', 'window', { t: 'na' }]], [['bt', 'window', windows()]]] as A[][])
      expect(brief(run([['bt', 'has_vent', no], ...w]))).toEqual([['no_vent_no_window', 'red']])
  })
  it('bathroom with a window, ventilation „Не“: one yellow finding', () => {
    expect(brief(run([['bt', 'has_vent', no], ['bt', 'window', windows([600, 600])]]))).toEqual([['no_vent_no_window', 'yellow']])
  })
  it('windows not checked: stays yellow and says so', () => {
    const f = run([['bt', 'has_vent', no], ['bt', 'window', { t: 'not_checked', reason: 'no_access' }]])
    expect(brief(f)).toEqual([['no_vent_no_window', 'yellow']])
    expect(f[0]!.observed).toContain('Не е проверено дали има прозорец')
  })
  it('unanswered window question: unknown, so yellow', () => {
    expect(brief(run([['bt', 'has_vent', no]]))).toEqual([['no_vent_no_window', 'yellow']])
  })
  it('a window in another room does not count', () => {
    expect(brief(run([['bt', 'has_vent', no], ['bt', 'window', { t: 'na' }], ['t', 'window', windows([600, 600])]]))).toEqual([['no_vent_no_window', 'red']])
  })
  it('11 breakers without a project count: no finding', () => expect(run([['general', 'breakers', { t: 'count', fact: 11 }]])).toEqual([]))
  it('air conditioners only: district heating answers are hidden and give no finding', () => {
    const f = (v: string[]) => run([['general', 'heating', { t: 'multi', v }], ['general', 'tec_access', no]])
    expect(f(['Климатици'])).toEqual([])
    expect(brief(f(['ТЕЦ']))).toEqual([['answer', 'yellow']])
  })
  it('old building: waterproofing and Act 15 are not asked and give no finding', () => {
    const a: A[] = [['bt', 'waterproof', no], ['general', 'act15', no]]
    expect(run(a)).toEqual([])
    expect(brief(run(a, NEW))).toEqual([['answer', 'info'], ['answer', 'red']])
  })
  it('no dishwasher outlet: only a note, not a defect', () => expect(brief(run([['kl', 'dw_water', no], ['kl', 'dw_power', no]]))).toEqual([['answer', 'info'], ['answer', 'info']]))
  it('earthing „Не е проверено“: no finding, and not reported as missing', () => {
    const i = input([['general', 'pe', { t: 'not_checked', reason: 'no_device' }]])
    expect(suggestFindings(i)).toEqual([])
    expect(missing(i, {}).some((m) => m.questionKey === 'pe')).toBe(false)
    expect(missing(input([]), {}).some((m) => m.questionKey === 'pe')).toBe(true)
  })
  it('floor „Компрометирано“: yellow', () => expect(brief(run([['b1', 'floor', { t: 'choice', v: 'Компрометирано' }]]))).toEqual([['bad_condition', 'yellow']]))
  it('two bedrooms: answers of a room that does not exist give nothing', () => {
    expect(run([['b3', 'floor', { t: 'choice', v: 'Компрометирано' }]])).toEqual([])
    expect(visibleScopes(input([])).filter((s) => s.room?.kind === 'bedroom')).toHaveLength(2)
  })
})

describe('answers', () => {
  it('„Да“, „Неприложимо“ and „Не е проверено“ give nothing for any question', () => {
    for (const value of [yes, { t: 'na' }, { t: 'not_checked', reason: 'other', detail: 'x' }] as AnswerValue[]) {
      const all = visibleScopes(input([], NEW)).flatMap((s) => s.groups.flatMap((g) => g.items.filter((i) => value.t !== 'check' || i.type === 'check').map((i): A => [s.scope, i.key, value])))
      expect(suggestFindings(input(all, NEW))).toEqual([])
    }
  })
  it('„Не“ on „Без видими течове…“ reads as a sentence, red', () => {
    const [f] = run([['general', 'no_leaks', no]])
    expect(f).toMatchObject({ severity: 'red', dedupeKey: 'general|no_leaks|answer', title: 'Видими следи от теч или влага' })
    expect(f!.observed).not.toMatch(/„Не“|Без видими/)
  })
  it('every shipped question that can be answered „Не“ has its own sentence', () => {
    const checks = (items: Item[]): Item[] => items.flatMap((i) => [...(i.type === 'check' ? [i] : []), ...checks(i.fields ?? [])])
    const all = checks([...checklist.general.flatMap((s) => s.items), ...Object.values(checklist.blocks).flatMap((b) => b.items)])
    expect(all.filter((i) => !NO_PHRASES[i.label]).map((i) => i.key)).toEqual([])
  })
  it('quotes a reworded question instead of guessing', () => {
    const c = load()
    c.general.flatMap((s) => s.items).find((i) => i.key === 'meter')!.label = 'Електромер: новият надпис'
    expect(run([['general', 'meter', no]], {}, { checklist: c })[0]).toMatchObject({ title: 'Електромер', observed: 'Отговор „Не“ на: Електромер: новият надпис' })
  })
  it('extra answers: further check is yellow, free parking is information', () => {
    const extra: AnswerValue = { t: 'check', v: 'extra' }
    expect(brief(run([['general', 'pe', extra], ['general', 'parking', extra]]))).toEqual([['answer', 'yellow'], ['answer', 'info']])
  })
  it('ignores unapproved questions until an admin enables them', () => {
    const a: A[] = [['b1', 'no_mold', no]]
    expect(run(a)).toEqual([])
    const c = load()
    c.blocks.condition!.items.find((i) => i.key === 'no_mold')!.approved = true
    expect(brief(run(a, {}, { checklist: c }))).toEqual([['answer', 'red']])
  })
  it('ignores questions outside the package', () => {
    expect(run([['general', 'basement', no]])).toEqual([])
    expect(run([['general', 'basement', no]], {}, { packageLevel: 'full' })).toHaveLength(1)
  })
})

describe('rules', () => {
  it('counts compare only with a project value and use the split', () => {
    const lights = (v: Partial<Extract<AnswerValue, { t: 'count' }>>) => run([['b1', 'lights', { t: 'count', fact: null, ...v }]])
    expect(lights({ fact: 3 })).toEqual([])
    expect(lights({ project: 3 })).toEqual([])
    expect(lights({ project: 3, split: { таван: 1, стена: 2 } })).toEqual([])
    expect(lights({ project: 4, split: { таван: 1, стена: 2 } })[0]).toMatchObject({ ruleKey: 'count_mismatch', severity: 'yellow', measurement: '3 бр. (проект 4 бр.)' })
    expect(lights({ project: 0, fact: 1 })).toHaveLength(1)
  })
  it('area: 0,50 m² difference is allowed, 0,51 is not, either way', () => {
    const area = (fact: number, project?: number) => brief(run([['general', 'area', num(fact, project)]]))
    expect(area(6250, 6200)).toEqual([])
    expect(area(6150, 6200)).toEqual([])
    expect(area(6251, 6200)).toEqual([['area_tolerance', 'yellow']])
    expect(area(6149, 6200)).toEqual([['area_tolerance', 'yellow']])
    expect(area(6251)).toEqual([])
  })
  it('height is not checked on a terrace, but is in every other room', () => {
    expect(run([['ter', 'room_size', size(2000)]], NEW)).toEqual([])
    for (const s of ['cor', 'kl', 'bt', 't']) expect(run([[s, 'room_size', size(2599)]], NEW)).toHaveLength(1)
    expect(run([['b1', 'room_size', size(2600)]], NEW)).toEqual([])
  })
  it('names each size that is off, in one finding', () => {
    const f = run([['b1', 'room_size', { t: 'dimensions', fact: { length: 4000, width: 2979, height: 2700 }, project: { length: 4021, width: 3000, height: null } }]])
    expect(f).toHaveLength(1)
    expect(f[0]!.observed).toBe('Дължина: 4,00 м при 4,021 м по проект, разлика 2,1 см. Широчина: 2,979 м при 3,00 м по проект, разлика 2,1 см.')
  })
  it('entrance door and entrance hall', () => {
    const door = (width: number, height: number): A => ['general', 'entry_size', { t: 'dimensions', fact: { width, height } }]
    expect(run([door(900, 2000)])).toEqual([])
    expect(brief(run([door(899, 1999)]))).toEqual([['entry_door_min', 'info']])
    expect(run([['cor', 'entry_width', num(1200)]])).toEqual([])
    expect(brief(run([['cor', 'entry_width', num(1299)]], NEW))).toEqual([['entry_width', 'yellow']])
    expect(run([['cor', 'entry_width', num(1300)]], NEW)).toEqual([])
  })
  it('toilet distances are notes', () => {
    expect(brief(run([['t', 'wc_axis', num(199)], ['t', 'wc_front', num(599)]]))).toEqual([['wc_axis', 'info'], ['wc_front', 'info']])
    expect(run([['t', 'wc_axis', num(200)], ['t', 'wc_front', num(600)]])).toEqual([])
  })
  it('window ratio is exact: one sixth and one seventh of the floor pass', () => {
    expect(ratioBelow(2_000_000n, 12_000_000n, 0.1667)).toBe(false)
    expect(ratioBelow(1_999_999n, 12_000_000n, 0.1667)).toBe(true)
    expect(ratioBelow(1_000_000n, 7_000_000n, 0.1429)).toBe(false)
    expect(ratioBelow(999_999n, 7_000_000n, 0.1429)).toBe(true)
    // Not 1/n: compared as ten-thousandths.
    expect(ratioBelow(15n, 100n, 0.15)).toBe(false)
    expect(ratioBelow(1499n, 10_000n, 0.15)).toBe(true)
  })
  it('window ratio per room: 12 m² floor with 2 m² passes in both, 1,8 m² only in the bedroom', () => {
    const f = (scope: string, w: AnswerValue) => brief(run([[scope, 'room_size', size(2700)], [scope, 'window', w]]))
    expect(f('kl', windows([1000, 2000]))).toEqual([])
    expect(f('kl', windows([1000, 1800]))).toEqual([['window_area_ratio', 'info']])
    expect(f('b1', windows([1000, 1800]))).toEqual([])
    expect(f('b1', windows([500, 1700], [500, 1700]))).toEqual([['window_area_ratio', 'info']])
    // Unknown size of one window: nothing is claimed.
    expect(f('b1', windows([500, 500], [null, 500]))).toEqual([])
    expect(f('bt', windows([100, 100]))).toEqual([])
  })
  it('one finding per failed field of a window, with separate keys', () => {
    const f = run([['b1', 'window', windows([1200, 1400, { works: no, shutter: { t: 'choice', v: 'Ръчни' }, shutter_ok: no }], [1200, 1400, { works: yes, shutter: { t: 'choice', v: 'Няма' }, shutter_ok: no }])]])
    expect(f.map((x) => x.dedupeKey)).toEqual([`b1|window.works|answer|${uuid(0)}`, `b1|window.shutter_ok|answer|${uuid(0)}`])
    expect(f[0]).toMatchObject({ questionKey: 'window', entryId: uuid(0), severity: 'yellow', observed: 'Прозорец / балконска врата 1 (1,20 × 1,40 м): не се отваря или затваря нормално.' })
  })
  it('compromised doors are reported once per door', () => {
    const bad: AnswerValue = { t: 'choice', v: 'Компрометирано' }
    const f = run([['general', 'door', { t: 'repeater', entries: [{ id: uuid(1), fields: { to: { t: 'choice', v: 'b1' }, condition: bad, trim: bad } }, { id: uuid(2), fields: { condition: { t: 'choice', v: 'Добро' } } }] }]])
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ severity: 'yellow', entryId: uuid(1) })
    expect(f[0]!.observed).toContain('Врата 1 (Спалня / стая b1)')
  })
  it('device readings count once approved', () => {
    const c = load()
    c.blocks.measure!.items[0]!.approved = true
    const reading = (v: boolean): A => ['b1', 'reading', { t: 'repeater', entries: [{ id: uuid(3), fields: { device: { t: 'choice', v: 'Влагомер' }, place: { t: 'text', v: 'под прозореца' }, value: { t: 'text', v: '22' }, unit: { t: 'text', v: '%' }, problem: { t: 'yesno', v } } }] }]
    expect(run([reading(true)])).toEqual([])
    expect(run([reading(false)], {}, { checklist: c })).toEqual([])
    expect(run([reading(true)], {}, { checklist: c })[0]).toMatchObject({ severity: 'yellow', measurement: '22 %', observed: 'Под прозореца: показание 22 %, отбелязано от инженера като проблем.' })
  })
  it('inventory never makes findings', () => {
    expect(run([['kl', 'item', { t: 'repeater', entries: [{ id: uuid(4), fields: { condition: { t: 'choice', v: 'Компрометирано' }, works: { t: 'choice', v: 'Не' } } }] }]])).toEqual([])
  })
  it('quotes a norm only after confirmation, and reads parameters and levels from the checklist', () => {
    expect(run([['ter', 'railing_h', num(1000)]])[0]!.norm).toBeNull()
    const c = load()
    const r = c.rules.find((x) => x.key === 'railing_height')!
    r.confirmed = true
    r.params!.minMm = 1100
    const [f] = run([['ter', 'railing_h', num(1099)]], {}, { checklist: c })
    expect(f).toMatchObject({ norm: 'Наредба № 7/2003, чл. 90', title: 'Парапет под 1,10 м' })
  })
  it('never cites a regulation in the text itself', () => {
    const f = run([['b1', 'room_size', size(2000, 2700)], ['cor', 'narrowest', num(500)], ['cor', 'entry_width', num(500)], ['ter', 'railing_h', num(500)]], NEW)
    expect(f.length).toBeGreaterThan(4)
    expect(f.map((x) => x.title + x.observed).join()).not.toMatch(/Наредба|чл\./)
  })
})
