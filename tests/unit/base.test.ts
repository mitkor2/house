import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseChecklist } from '@/domain/checklist/schema'
import type { AnswerRecord, InspectionContext, Room } from '@/domain/checklist/types'
import { visibleScopes } from '@/domain/checklist/visibility'
import { formatPhone, normalizePhone } from '@/domain/phone'
import { grossFromNet, priceFromGross, quote } from '@/domain/pricing'
import { formatEuro, formatMetres, parseArea, parseCentimetres, parseMetres } from '@/domain/units'
import { checkTransition, type Role } from '@/domain/workflow'

describe('units', () => {
  it('parses comma and dot without floats', () => {
    expect(parseMetres('2,51')).toBe(2510)
    expect(parseMetres('2.51')).toBe(2510)
    expect(parseMetres('0,8875')).toBe(888)
    expect(parseCentimetres('12')).toBe(120)
    expect(parseArea('150,01')).toBe(15_001)
    for (const bad of ['', 'abc', '-1', '1,2,3', ',5']) expect(parseMetres(bad)).toBeNull()
  })
  it('formats', () => {
    expect(formatMetres(2510)).toBe('2,51 м')
    expect(formatMetres(888)).toBe('0,888 м')
    expect(formatEuro(18_000)).toBe('180 €')
    expect(formatEuro(18_050)).toBe('180,50 €')
  })
})
describe('phone', () => {
  it('treats local and international form as one number', () => {
    for (const s of ['0877 190 023', '+359877190023', '00359 877 190 023', '+359 0877 190 023', '359877190023']) expect(normalizePhone(s)).toBe('+359877190023')
    for (const s of ['', '123', '0877', 'abc', '+359877190023999']) expect(normalizePhone(s)).toBeNull()
    expect(formatPhone('+359877190023')).toBe('0877 190 023')
  })
})
describe('pricing', () => {
  const rules = [
    { propertyType: 'apartment', areaOverDm2: null, areaUpToDm2: 15_000, netCents: 15_000 },
    { propertyType: 'apartment', areaOverDm2: 15_000, areaUpToDm2: null, netCents: 17_000 },
    { propertyType: 'house', areaOverDm2: null, areaUpToDm2: 25_000, netCents: 17_000 },
    { propertyType: 'house', areaOverDm2: 25_000, areaUpToDm2: null, netCents: 20_000 },
  ] as const
  it.each([['apartment', '150', 18_000], ['apartment', '150,01', 20_400], ['apartment', '151', 20_400], ['house', '250', 20_400], ['house', '251', 24_000]] as const)('%s %s', (t, area, gross) => {
    expect(quote([...rules], t, parseArea(area)!, 2000)?.grossCents).toBe(gross)
  })
  it('keeps an agreed total exactly and splits the VAT out of it', () => {
    expect(priceFromGross(25_000, 2000)).toEqual({ netCents: 20_833, vatRateBp: 2000, grossCents: 25_000 })
    expect(priceFromGross(18_000, 2000).netCents).toBe(15_000)
    for (let g = 1; g < 30_000; g += 7) expect(grossFromNet(priceFromGross(g, 2000).netCents, 2000) - g).toBeOneOf([-1, 0, 1])
  })
  it('has no price without rules', () => expect(quote([], 'house', 100, 2000)).toBeNull())
})
describe('workflow', () => {
  const by = (id: string, ...roles: Role[]) => ({ actor: { id, roles }, engineerId: 'e', hasActiveAppointment: true })
  it('lets only an admin review and approve, also an inspection of their own', () => {
    for (const id of ['e', 'a']) {
      expect(checkTransition('submitted', 'in_review', by(id, 'admin', 'engineer'))).toBeNull()
      expect(checkTransition('in_review', 'approved', by(id, 'admin', 'engineer'))).toBeNull()
      for (const [from, to] of [['submitted', 'in_review'], ['in_review', 'approved'], ['in_review', 'returned'], ['sent', 'in_review']] as const)
        expect(checkTransition(from, to, { ...by(id, 'engineer', 'reviewer'), note: 'x' })).toBe('forbidden')
    }
    expect(checkTransition('in_review', 'approved', { ...by('a'), actor: null })).toBe('forbidden')
  })
  it('needs a confirmed hour, a note and an allowed edge', () => {
    expect(checkTransition('calling', 'scheduled', { ...by('a', 'admin'), hasActiveAppointment: false })).toBe('appointment_required')
    expect(checkTransition('in_review', 'returned', by('r', 'admin'))).toBe('note_required')
    expect(checkTransition('submitted', 'sent', by('a', 'admin'))).toBe('not_allowed')
    expect(checkTransition('approved', 'cancelled', { ...by('a', 'admin'), note: 'x' })).toBe('not_allowed')
    expect(checkTransition('in_review', 'cancelled', { ...by('a', 'admin'), note: 'x' })).toBeNull()
    expect(checkTransition('in_review', 'cancelled', { ...by('a', 'admin'), note: 'x', hasApprovedVersion: true })).toBe('not_allowed')
    expect(checkTransition('scheduled', 'in_progress', by('other', 'engineer'))).toBe('forbidden')
  })
})
describe('checklist visibility', () => {
  const checklist = parseChecklist(JSON.parse(readFileSync('checklist.json', 'utf8')))
  const context: InspectionContext = { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: false, hasGas: false, hasPlan: false }
  const rooms: Room[] = ['corridor', 'kitchen_living', 'bedroom', 'bedroom', 'bath_toilet', 'toilet', 'terrace'].map((kind, i) => ({ id: `r${i}`, kind, name: `${kind} ${i}`, sortOrder: i }))
  const keys = (answers: AnswerRecord[] = [], over: Partial<InspectionContext> = {}, level: 'basic' | 'detailed' | 'full' = 'detailed') =>
    visibleScopes({ checklist, context: { ...context, ...over }, packageLevel: level, rooms, answers }).flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => `${s.scope}:${i.key}`)))
  const heating = (v: string[]): AnswerRecord => ({ scope: 'general', questionKey: 'heating', value: { t: 'multi', v } })
  it('shows district heating questions only when chosen', () => {
    expect(keys([heating(['Климатици'])]).filter((k) => k.includes(':tec_'))).toEqual([])
    expect(keys([heating(['Климатици', 'ТЕЦ'])]).filter((k) => k.includes(':tec_'))).toHaveLength(4)
  })
  it('asks new-build questions only for new buildings', () => {
    expect(keys().some((k) => /:(waterproof|act15|entry_width)$/.test(k))).toBe(false)
    expect(keys([], { stage: 'new' }).filter((k) => /:(waterproof|act15|entry_width)$/.test(k))).toHaveLength(4)
  })
  it('creates only the existing rooms and hides unapproved, disabled, automatic and handover questions', () => {
    const all = keys()
    expect(new Set(all.map((k) => k.split(':')[0]))).toEqual(new Set(['general', ...rooms.map((r) => r.id)]))
    expect(all.some((k) => /:(no_mold|tiles_ok|electric_ok|reading|riser_count|lv_count|wm_numbers|rad_total|size_match|keys)$/.test(k))).toBe(false)
  })
  it('honours package level and askIn', () => {
    expect(keys().includes('general:basement')).toBe(false)
    expect(keys([], {}, 'full').includes('general:basement')).toBe(true)
    expect(keys().includes('r1:ac_power')).toBe(true)
  })
})
