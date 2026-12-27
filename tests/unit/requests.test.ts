import { describe, expect, it } from 'vitest'
import { callOrder, filtersSchema } from '@/domain/request-filters'
import { BEFORE_APPROVAL, parseSlots, phoneFragments } from '@/domain/requests'

describe('request helpers', () => {
  it('reduces every way of typing a phone to digits found in the stored number', () => {
    const stored = '359877190023'
    for (const q of ['0877 190 023', '+359 877 190 023', '00359877190023', '+359 0877 190 023', '0877-19', '190 023', '(0877) 190', '023'])
      expect(phoneFragments(q)?.some((f) => stored.includes(f)), q).toBe(true)
    for (const q of ['Иван', 'HC-2026-0001', '08', 'бл. 45', '']) expect(phoneFragments(q), q).toBeNull()
  })
  it('knows what can still be cancelled', () => {
    expect(BEFORE_APPROVAL).toEqual(['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned'])
  })
  it('ignores malformed slots', () => {
    expect(parseSlots([{ date: '2027-01-11', part: 'morning' }])).toHaveLength(1)
    expect(parseSlots({ a: 1 })).toEqual([])
    expect(parseSlots([{ date: 'x', part: 'night' }])).toEqual([])
  })
  it('orders the calls: due promises, then the newest, then later promises', () => {
    const now = new Date('2032-05-12T09:00:00Z')
    const row = (id: string, created: string, call: string | null = null) => ({ id, createdAt: new Date(`2032-05-${created}Z`), callAt: call ? new Date(`2032-05-${call}Z`) : null })
    const rows = [row('old', '10T08:00:00'), row('tomorrow', '09T08:00:00', '13T08:00:00'), row('due', '08T08:00:00', '12T08:59:00'), row('new', '12T08:00:00'), row('late', '07T08:00:00', '11T08:00:00')]
    expect(callOrder(rows, now).map((r) => r.id)).toEqual(['late', 'due', 'new', 'old', 'tomorrow'])
  })
  it('ignores malformed filters and searches everywhere', () => {
    expect(filtersSchema.parse({ page: '-3', tab: 'x' })).toEqual({ q: '', tab: 'call', page: 1 })
    expect(filtersSchema.parse({ q: ' Тест ', tab: 'visits' })).toEqual({ q: 'Тест', tab: 'all', page: 1 })
  })
})
