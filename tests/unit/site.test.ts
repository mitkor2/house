import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyPatch, approvals, diffChecklists, EditError, type Patch } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import { addressKey, EMPTY_DRAFT, firstInvalidStep, inRegion, stepErrors, submissionSchema, weekday } from '@/domain/request-form'
import { formatDays, fromPrice, internationalPhone, tierLabel } from '@/domain/site'
import { SETTINGS } from '@/server/settings'
import { filled } from '../helpers/submission'

const facts = { today: '2026-12-26', workingDays: [1, 2, 3, 4, 5, 6] }
const when = (over: object) => stepErrors(2, filled(over), facts)

describe('request form', () => {
  it('walks through the steps in order', () => {
    expect(firstInvalidStep(EMPTY_DRAFT, facts)).toBe(0)
    expect(firstInvalidStep({ ...EMPTY_DRAFT, package: 'unsure' }, facts)).toBe(1)
    expect(firstInvalidStep(filled({ name: '' }), facts)).toBe(3)
    expect(firstInvalidStep(filled(), facts)).toBe(4)
  })
  it('checks the hours', () => {
    expect(when({ slots: [{ date: '2026-12-25', part: 'morning' }] })).toHaveProperty(['slots.0.date'])
    expect(when({ slots: [{ date: '2027-01-03', part: 'morning' }] })['slots.0.date']).toContain('Не работим')
    expect(when({ slots: [{ date: '2027-02-30', part: 'morning' }] })).toHaveProperty(['slots.0.date'])
    expect(when({ slots: [{ date: '2027-01-04', part: 'noon' }, { date: '2027-01-04', part: 'noon' }] })).toHaveProperty(['slots.1.date'])
    expect(when({ slots: [{ date: '', part: '' }], asap: true })).toEqual({})
    expect(weekday('2026-12-26')).toBe(6)
  })
  it('asks for a floor in apartments and a district in Sofia only', () => {
    expect(stepErrors(1, filled({ floor: '' }), facts)).toHaveProperty('floor')
    expect(stepErrors(1, filled({ floor: '', propertyType: 'house' }), facts)).toEqual({})
    expect(stepErrors(1, filled({ district: '', city: 'гр. София' }), facts)).toHaveProperty('district')
    expect(stepErrors(1, filled({ district: '', city: 'Самоков' }), facts)).toEqual({})
  })
  it('refuses a javascript link, a missing consent and unknown values on the server', () => {
    const ok = (x: unknown) => submissionSchema(facts).safeParse(x).success
    expect(ok(filled())).toBe(true)
    expect(ok(filled({ listingUrl: 'javascript:alert(1)' }))).toBe(false)
    expect(ok(filled({ consent: false }))).toBe(false)
    expect(ok({ ...filled(), construction: 'gold' })).toBe(false)
    expect(ok({})).toBe(false)
  })
  it('recognises the region however it is written', () => {
    const regions = SETTINGS.regions.parse(undefined)
    for (const c of ['София', 'гр. София', ' СОФИЯ ', 'град Перник', 'Sofia', 'с. Лозен, Софийска област', 'Лозен (Софийска област)']) expect(inRegion(c, regions), c).toBe(true)
    for (const c of ['Пловдив', 'Варна', 'Нова София']) expect(inRegion(c, regions), c).toBe(false)
  })
  it('sees the same address behind small differences', () => {
    const k = addressKey({ city: 'София', district: 'Младост', address: 'ул. Примерна 1, ап. 5' })
    expect(addressKey({ city: 'гр. София', district: '', address: 'улица Примерна №1 ап 5' })).toBe(k)
    expect(addressKey({ city: 'София', district: 'Младост', address: 'ул. Примерна 1, ап. 6' })).not.toBe(k)
    expect(addressKey({ city: 'София', district: 'Младост' })).not.toBe(addressKey({ city: 'София', district: 'Люлин' }))
  })
})
describe('site texts', () => {
  it('formats prices, days and phones', () => {
    const t = (grossCents: number, areaOverDm2: number | null, areaUpToDm2: number | null) => ({ propertyType: 'apartment' as const, grossCents, areaOverDm2, areaUpToDm2 })
    expect(fromPrice([])).toBeNull()
    expect(fromPrice([t(20_400, 15_000, null), t(18_000, null, 15_000)])).toBe('От 180 €')
    expect(fromPrice([t(18_000, null, null)])).toBe('180 €')
    expect(tierLabel(t(1, null, 15_000))).toBe('Апартамент до 150 кв.м')
    expect(formatDays([1, 2, 3, 4, 5, 6])).toBe('от понеделник до събота')
    expect(formatDays([1, 3])).toBe('понеделник, сряда')
    expect(internationalPhone('+359884547882')).toBe('+359 884 547 882')
  })
})
describe('checklist editor', () => {
  const c = parseChecklist(JSON.parse(readFileSync('checklist.json', 'utf8')))
  const heating = c.general.flatMap((s) => s.items).find((i) => i.key === 'heating')!
  const edit = (over: Partial<Extract<Patch, { op: 'item' }>>): Patch => ({ op: 'item', key: 'heating', label: heating.label, enabled: true, minPackage: '', onNo: '', severity: '', options: heating.options!, ...over })
  it('lists sections, rooms and questions waiting for approval', () => {
    const keys = approvals(c).map((a) => `${a.kind}:${a.key}`)
    expect(keys).toEqual(expect.arrayContaining(['section:house_ext', 'room:storage', 'item:no_mold', 'item:tiles_ok', 'item:electric_ok', 'item:reading']))
    expect(approvals(c).every((a) => !a.approved)).toBe(true)
  })
  it('approves without touching the source', () => {
    const r = applyPatch(c, { op: 'approve', kind: 'item', key: 'no_mold', approved: true })
    expect(r.changed).toEqual(['approved'])
    expect(approvals(r.checklist).find((a) => a.key === 'no_mold')?.approved).toBe(true)
    expect(approvals(c).find((a) => a.key === 'no_mold')?.approved).toBe(false)
    expect(diffChecklists(c, r.checklist)).toEqual([expect.objectContaining({ what: ['одобрение'] })])
    expect(() => applyPatch(c, { op: 'approve', kind: 'item', key: 'heating', approved: true })).toThrow(EditError)
  })
  it('protects answers other questions depend on', () => {
    expect(() => applyPatch(c, edit({ options: heating.options!.filter((o) => o !== 'ТЕЦ') }))).toThrow('ТЕЦ')
    expect(applyPatch(c, edit({ options: [...heating.options!, 'Пелети'] })).changed).toEqual(['options'])
    expect(applyPatch(c, edit({})).changed).toEqual([])
  })
  it('keeps the measuring unit in the question', () => {
    const cm = [...c.general.flatMap((s) => s.items), ...Object.values(c.blocks).flatMap((b) => b.items)].find((i) => i.type === 'number' && i.label.includes('(см)'))!
    expect(() => applyPatch(c, edit({ key: cm.key, label: 'Отстояние', options: [] }))).toThrow('мерната единица')
  })
  it('adds a question with a unique key', () => {
    const add: Patch = { op: 'add', group: 'block:electric', label: 'Измислен въпрос', type: 'check', minPackage: 'full', options: [] }
    const twice = applyPatch(applyPatch(c, add).checklist, add)
    expect(twice.target).toBe('custom_2')
    expect(twice.checklist.blocks.electric!.items.at(-1)).toMatchObject({ key: 'custom_2', minPackage: 'full', onNo: 'finding' })
  })
  it('confirms a rule and refuses broken numbers', () => {
    const rule = c.rules.find((r) => r.key === 'min_height')!
    const p = (over: object): Patch => ({ op: 'rule', key: rule.key, text: rule.text, norm: rule.norm!, confirmed: true, params: { minMm: 2600 }, ...over })
    expect(applyPatch(c, p({})).changed).toEqual(['confirmed'])
    expect(() => applyPatch(c, p({ params: { minMm: 2600.5 } }))).toThrow('цели числа')
    expect(() => applyPatch(c, p({ params: {} }))).toThrow(EditError)
  })
})
