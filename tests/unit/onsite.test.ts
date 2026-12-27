import { describe, expect, it } from 'vitest'
import { fakeChecklist, FAKE_ROOMS } from '../fakes/use-fake-inspection'
import { annotationGeometry, isMark } from '@/domain/annotations'
import { missing, progress } from '@/domain/checklist/completeness'
import { formatAnswer } from '@/domain/checklist/format'
import { formatInput, parseInput } from '@/domain/checklist/number-input'
import { generateRooms, initialSetup, nextRoomName, type RoomSetup } from '@/domain/checklist/rooms'
import type { AnswerRecord, AnswerValue, Item, Room } from '@/domain/checklist/types'
import { visibleScopes, type InspectionInput } from '@/domain/checklist/visibility'

const checklist = fakeChecklist()
let n = 0
const id = () => `id${n++}`
const setup = (over: Partial<RoomSetup> & { counts: Record<string, number> }): RoomSetup => ({ kitchenLiving: false, bathToilet: true, ...over })
const names = (s: RoomSetup, existing: Room[] = []) => generateRooms(checklist, s, existing, id).map((r) => r.name)

describe('room setup', () => {
  it('two bedrooms never create a third one', () => {
    expect(names(setup({ counts: { bedroom: 2 } }))).toEqual(['Спалня 1', 'Спалня 2'])
    expect(names(setup({ counts: { bedroom: 1 } }))).toEqual(['Спалня'])
    expect(names(setup({ counts: { bedroom: 0 } }))).toEqual([])
  })
  it('a combined kitchen replaces kitchen and living room', () => {
    const counts = { kitchen: 1, living: 1, kitchen_living: 1 }
    expect(names(setup({ counts, kitchenLiving: true }))).toEqual(['Кухня с всекидневна'])
    expect(names(setup({ counts }))).toEqual(['Кухня', 'Всекидневна'])
  })
  it('bathroom with toilet plus a separate toilet', () => {
    const counts = { bath_toilet: 1, bathroom: 1, toilet: 1 }
    expect(names(setup({ counts }))).toEqual(['Баня с тоалетна', 'Тоалетна'])
    expect(names(setup({ counts, bathToilet: false }))).toEqual(['Баня', 'Тоалетна'])
  })
  it('keeps ids and own names of existing rooms', () => {
    const old: Room[] = [{ id: 'a', kind: 'bedroom', name: 'Детска', sortOrder: 0 }, { id: 'b', kind: 'bedroom', name: 'Спалня 2', sortOrder: 1 }]
    const s = initialSetup(old)
    expect(s.counts).toEqual({ bedroom: 2 })
    expect(generateRooms(checklist, { ...s, counts: { bedroom: 3 } }, old, () => 'new').map((r) => [r.id, r.name])).toEqual([['a', 'Детска'], ['b', 'Спалня 2'], ['new', 'Спалня 3']])
  })
  it('never offers a room type that is not approved', () => {
    const c = fakeChecklist()
    c.rooms.storage!.approved = false
    expect(generateRooms(c, setup({ counts: { storage: 2 } }), [], id)).toEqual([])
  })
  it('names an added room without repeating a name', () => {
    expect(nextRoomName(checklist, 'bedroom', FAKE_ROOMS)).toBe('Спалня 3')
    expect(nextRoomName(checklist, 'storage', FAKE_ROOMS)).toBe('Склад')
    expect(nextRoomName(checklist, 'terrace', FAKE_ROOMS)).toBe('Тераса 2')
  })
})

describe('number input', () => {
  it('accepts comma and dot and stores integers', () => {
    expect(parseInput('2,51', 'm')).toEqual({ ok: true, value: 2510 })
    expect(parseInput('2.51', 'm')).toEqual({ ok: true, value: 2510 })
    expect(parseInput('9,5', 'cm')).toEqual({ ok: true, value: 95 })
    expect(parseInput('62,4', 'm2')).toEqual({ ok: true, value: 6240 })
    expect(parseInput('11', 'count')).toEqual({ ok: true, value: 11 })
    expect(parseInput(' ', 'm')).toEqual({ ok: true, value: null })
  })
  it('reports what it cannot read or store instead of dropping it', () => {
    for (const s of ['2,5,1', 'abc', '-1', ',5', '9999999']) expect(parseInput(s, 'm').ok, s).toBe(false)
    expect(parseInput('2,5', 'count').ok).toBe(false)
    expect(parseInput('251', 'm')).toMatchObject({ ok: false, error: expect.any(String) })
    expect(parseInput('90', 'm')).toMatchObject({ ok: false })
  })
  it('round-trips', () => {
    expect(formatInput(2510, 'm')).toBe('2,51')
    expect(formatInput(95, 'cm')).toBe('9,5')
    expect(formatInput(0, 'count')).toBe('0')
    expect(formatInput(null, 'm')).toBe('')
  })
})

describe('completeness', () => {
  const input = (answers: AnswerRecord[] = [], rooms = FAKE_ROOMS): InspectionInput => ({
    checklist, rooms, answers, packageLevel: 'detailed',
    context: { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: false, hasGas: false, hasPlan: false },
  })
  const [corridor, , bedroom, , , , terrace] = FAKE_ROOMS as [Room, Room, Room, Room, Room, Room, Room]
  const a = (scope: string, questionKey: string, value: AnswerValue): AnswerRecord => ({ scope, questionKey, value })
  const keys = (answers: AnswerRecord[], scope: string, photos: Record<string, number> = {}) => missing(input(answers), photos).filter((m) => m.scope === scope).map((m) => m.questionKey)

  it('asks for every visible required question and never for remarks or inventories', () => {
    const all = missing(input(), {}).map((m) => m.questionKey)
    expect(all).toContain('panel')
    for (const k of ['entry_note', 'notes', 'meter_no', 'item', 'reading', 'tec_place', 'waterproof']) expect(all).not.toContain(k)
  })
  it('is empty when everything is answered or marked', () => {
    const answers = visibleScopes(input()).flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => a(s.scope, i.key, { t: 'not_checked', reason: 'no_access' }))))
    expect(missing(input(answers), {})).toEqual([])
    expect(Object.values(progress(input(answers), {})).every((p) => p.done === p.total)).toBe(true)
  })
  it('counts zero pieces as an answer, an empty measurement or a project value alone not', () => {
    expect(keys([a(corridor.id, 'sockets', { t: 'count', fact: 0 })], corridor.id)).not.toContain('sockets')
    expect(keys([a(corridor.id, 'sockets', { t: 'count', fact: null, project: 3 })], corridor.id)).toContain('sockets')
    expect(keys([a(corridor.id, 'narrowest', { t: 'number', fact: null })], corridor.id)).toContain('narrowest')
  })
  it('needs all sizes, but no height on a terrace', () => {
    const size = { t: 'dimensions', fact: { length: 3000, width: 1000 } } as const
    expect(keys([a(corridor.id, 'room_size', size)], corridor.id)).toContain('room_size')
    expect(keys([a(terrace.id, 'room_size', size)], terrace.id)).not.toContain('room_size')
    expect(keys([a('general', 'entry_size', { t: 'dimensions', fact: { width: 900, height: 2000 } })], 'general')).not.toContain('entry_size')
  })
  it('needs the minimum of photos per room', () => {
    expect(keys([], bedroom.id, { [`${bedroom.id}|photos`]: 1 })).toContain('photos')
    expect(keys([], bedroom.id, { [`${bedroom.id}|photos`]: 1, [`${bedroom.id}|walls`]: 1 })).not.toContain('photos')
  })
  it('names the unfinished entry of a list', () => {
    const w = (fields: Record<string, AnswerValue>): AnswerValue => ({ t: 'repeater', entries: [{ id: 'x', fields }] })
    const full: Record<string, AnswerValue> = {
      width: { t: 'number', fact: 1200 }, height: { t: 'number', fact: 1400 }, sill: { t: 'number', fact: 900 }, frame: { t: 'choice', v: 'ПВЦ' },
      works: { t: 'check', v: 'yes' }, net: { t: 'choice', v: 'Няма' }, shutter: { t: 'choice', v: 'Няма' },
    }
    expect(keys([a(bedroom.id, 'window', w(full))], bedroom.id)).not.toContain('window')
    const m = missing(input([a(bedroom.id, 'window', w({ ...full, shutter: { t: 'choice', v: 'Ръчни' } }))]), {}).find((x) => x.scope === bedroom.id && x.questionKey === 'window')
    expect(m?.label).toBe('Прозорец / балконска врата № 1: Щорите работят')
    expect(keys([], bedroom.id)).toContain('window')
    expect(keys([a(bedroom.id, 'window', { t: 'repeater', entries: [] })], bedroom.id)).not.toContain('window')
    expect(keys([a(bedroom.id, 'window', { t: 'na' })], bedroom.id)).not.toContain('window')
    expect(keys([a('general', 'door', w({ to: { t: 'choice', v: bedroom.id }, material: { t: 'choice', v: 'Няма врата / свод' } }))], 'general')).not.toContain('door')
  })
  it('ignores a note stored without a value', () => {
    expect(keys([{ scope: 'general', questionKey: 'panel', value: null as unknown as AnswerValue, note: 'x' }], 'general')).toContain('panel')
  })
})

describe('answer text and marks', () => {
  it('describes answers in words', () => {
    const item = (o: Partial<Item>) => ({ key: 'k', label: 'x (м)', type: 'number', ...o }) as Item
    expect(formatAnswer(item({}), { t: 'number', fact: 2510, project: 2600 })).toBe('2,51 м (по проект 2,60 м)')
    expect(formatAnswer(item({ type: 'dimensions' }), { t: 'dimensions', fact: { length: 4000, width: 3000, height: 2550 } })).toBe('4,00 × 3,00 × 2,55 м')
    expect(formatAnswer(item({ type: 'count' }), { t: 'count', fact: 3, split: { таван: 1, стена: 2 } })).toBe('3 бр., таван 1, стена 2')
    expect(formatAnswer(item({}), null)).toBe('Без отговор')
  })
  it('keeps marks relative to the picture', () => {
    const c = { type: 'circle', x1: 0.75, y1: 0.5, x2: 0.25, y2: 0.25 } as const
    expect(annotationGeometry(c, 1000, 400)).toMatchObject({ cx: 500, cy: 150, rx: 250, ry: 50 })
    expect(isMark({ ...c, x2: 0.75, y2: 0.505 })).toBe(false)
  })
})
