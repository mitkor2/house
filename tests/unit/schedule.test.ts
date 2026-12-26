import { describe, expect, it } from 'vitest'
import { daySlots, isWithinWorkingHours, visitEnd, visitStart } from '@/domain/schedule'
import { buildIcs } from '@/server/messaging/ics'
import { fill, TEMPLATES, unknownPlaceholders } from '@/server/messaging/templates'

const wh = { days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '19:00' }
describe('slots', () => {
  const base = { durationMin: 120, travelMin: 45, workingHours: wh, now: new Date('2030-01-01T00:00:00Z') }
  it('blocks hours whose visit or travel touches another visit', () => {
    const at = visitStart('2030-01-08', '12:00')!
    const busy = [{ startsAt: at, blockedUntil: visitEnd(at, 165) }]
    const s = Object.fromEntries(daySlots({ ...base, date: '2030-01-08', busy }).map((x) => [x.time, x.state]))
    expect(s['09:00']).toBe('free') // 09:00 + 2:45 = 11:45
    expect(s['09:30']).toBe('busy')
    expect(s['14:30']).toBe('busy')
    expect(s['15:00']).toBe('free')
    expect(s['17:00']).toBe('free')
    expect(s['17:30']).toBeUndefined()
  })
  it('has no hours on Sunday and marks past ones', () => {
    expect(daySlots({ ...base, date: '2030-01-06', busy: [] })).toEqual([])
    expect(daySlots({ ...base, date: '2030-01-08', busy: [], now: visitStart('2030-01-08', '10:00')! })[2]!.state).toBe('past')
  })
  it('keeps wall-clock hours across both clock changes', () => {
    expect(visitStart('2027-03-27', '10:00')!.toISOString()).toBe('2027-03-27T08:00:00.000Z')
    expect(visitStart('2027-03-29', '10:00')!.toISOString()).toBe('2027-03-29T07:00:00.000Z')
    expect(visitStart('2027-03-28', '03:30')).toBeNull()
    expect(visitStart('2027-10-31', '10:00')!.toISOString()).toBe('2027-10-31T08:00:00.000Z')
    const days = { ...wh, days: [7] }
    for (const date of ['2027-03-28', '2027-10-31']) {
      const slots = daySlots({ ...base, workingHours: days, date, busy: [] })
      expect(slots[0]!.time).toBe('09:00')
      expect(slots).toHaveLength(17)
      expect(isWithinWorkingHours(slots[16]!.startsAt, visitEnd(slots[16]!.startsAt, 120), days)).toBe(true)
      expect(isWithinWorkingHours(slots[16]!.startsAt, visitEnd(slots[16]!.startsAt, 121), days)).toBe(false)
    }
  })
})
describe('ics', () => {
  const ics = buildIcs({
    method: 'REQUEST', uid: 'r-1', sequence: 3, startsAt: new Date('2030-01-08T10:00:00Z'), endsAt: new Date('2030-01-08T12:00:00Z'), stamp: new Date('2030-01-01T00:00:00.123Z'),
    summary: 'Оглед; а, б \\ в', location: 'ул. „Много дълга измислена улица“ 12, вход А, ап. 5, Лозенец, София'.repeat(2), description: 'Ред 1\nРед 2',
    organizer: { name: 'House "Check"', email: 'a@x.invalid' }, attendee: 'b@x.invalid\r\nBEGIN:VALARM',
  })
  it('folds to 75 octets without breaking characters', () => {
    for (const l of ics.split('\r\n')) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75)
    expect(ics).not.toContain('\uFFFD')
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n')
  })
  it('escapes, uses UTC and cannot be injected', () => {
    const flat = ics.replace(/\r\n /g, '')
    expect(flat).toContain('SUMMARY:Оглед\\; а\\, б \\\\ в\r\n')
    expect(flat).toContain('DESCRIPTION:Ред 1\\nРед 2')
    expect(flat).toContain('DTSTART:20300108T100000Z')
    expect(flat).toContain('DTSTAMP:20300101T000000Z')
    expect(flat).toContain('SEQUENCE:3')
    expect(flat).toContain(`ORGANIZER;CN="House  Check ":mailto:a@x.invalid`)
    expect(flat).not.toMatch(/^BEGIN:VALARM/m)
  })
})
describe('templates', () => {
  it('declare every placeholder they use and never promise what we must not', () => {
    for (const [name, t] of Object.entries(TEMPLATES)) {
      expect(unknownPlaceholders(name, t.subject + t.body), name).toEqual([])
      expect(t.subject + t.body).not.toMatch(/сертифициран|гарантираме|патентован/i)
      expect(t.channel === 'sms' ? t.subject : 'x').toBe(t.channel === 'sms' ? '' : 'x')
    }
  })
  it('does not expand values', () => expect(fill('{име} {адрес} {x}', { '{име}': '{адрес}', '{адрес}': 'а' })).toBe('{адрес} а {x}'))
})
