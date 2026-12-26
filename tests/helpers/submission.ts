import type { RequestDraft } from '@/domain/request-form'
import { EMPTY_DRAFT } from '@/domain/request-form'
import { DateTime } from 'luxon'

/** Next working Tuesday, always in the future. */
export const nextTuesday = () => DateTime.now().setZone('Europe/Sofia').plus({ weeks: 1 }).set({ weekday: 2 }).toISODate()!
let n = 0
export const freshPhone = () => `0887${String(Date.now() % 1000).padStart(3, '0')}${String(n++ % 1000).padStart(3, '0')}`
/** A complete, valid form of an invented person. */
export const filled = (over: Partial<RequestDraft> & { ref?: string; extra?: string } = {}) => ({
  ...EMPTY_DRAFT, package: 'detailed' as const, propertyType: 'apartment' as const, city: 'София', district: 'Измислен квартал', address: 'ул. Примерна 1', area: '62', floor: '3',
  stage: 'old' as const, construction: 'panel' as const, rooms: '2', slots: [{ date: nextTuesday(), part: 'morning' as const }], accessBy: 'broker' as const,
  name: 'Тест Купувач', phone: freshPhone(), consent: true, ...over,
})
