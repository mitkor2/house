import type { SiteRequest } from '@/domain/request-form'
import { DateTime } from 'luxon'

/** Next working Tuesday, always in the future. */
export const nextTuesday = () => DateTime.now().setZone('Europe/Sofia').plus({ weeks: 1 }).set({ weekday: 2 }).toISODate()!
let n = 0
export const freshPhone = () => `0887${String(Date.now() % 1000).padStart(3, '0')}${String(n++ % 1000).padStart(3, '0')}`
/** A complete, valid form of an invented person. */
export const filled = (over: Partial<Omit<SiteRequest, 'consent'>> & { consent?: boolean } = {}) => ({ name: 'Тест Купувач', phone: freshPhone(), note: '', consent: true, package: '', ref: '', extra: '', ...over })
