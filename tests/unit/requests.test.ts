import { describe, expect, it } from 'vitest'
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
})
