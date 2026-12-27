import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyPatch, approvals, diffChecklists, EditError, type Patch } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import { formErrors } from '@/domain/form-errors'
import { callRequestSchema, inRegion, siteRequestSchema } from '@/domain/request-form'
import { formatDays, fromPrice, internationalPhone, tierLabel } from '@/domain/site'
import { SETTINGS } from '@/server/settings'
import { filled } from '../helpers/submission'

describe('request form', () => {
  it('needs only a name, a phone and the consent', () => {
    expect(formErrors(siteRequestSchema, filled())).toEqual({})
    expect(Object.keys(formErrors(siteRequestSchema, {})).sort()).toEqual(['consent', 'name', 'phone'])
    expect(formErrors(siteRequestSchema, filled({ phone: '12' }))).toHaveProperty('phone')
    expect(siteRequestSchema.safeParse(filled({ consent: false })).success).toBe(false)
    for (const name of ['', '<b>Иван</b>', 'https://evil']) expect(callRequestSchema.safeParse({ name, phone: '0887 123 456' }).success, name).toBe(false)
  })
  it('a request from a call needs a name and a phone', () => {
    expect(callRequestSchema.parse({ name: ' Тест ', phone: '0887 123 456' })).toMatchObject({ name: 'Тест', note: '' })
  })
  it('recognises the region however it is written', () => {
    const regions = SETTINGS.regions.parse(undefined)
    for (const c of ['София', 'гр. София', ' СОФИЯ ', 'град Перник', 'Sofia', 'с. Лозен, Софийска област', 'Лозен (Софийска област)']) expect(inRegion(c, regions), c).toBe(true)
    for (const c of ['Пловдив', 'Варна', 'Нова София']) expect(inRegion(c, regions), c).toBe(false)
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
