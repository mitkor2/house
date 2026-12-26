import { DateTime } from 'luxon'

export const ZONE = 'Europe/Sofia'
export const toSofia = (d: Date) => DateTime.fromJSDate(d, { zone: ZONE }).setLocale('bg')
/** 12.03.2026 */
export const formatDate = (d: Date) => toSofia(d).toFormat('dd.MM.yyyy')
/** 14:30 */
export const formatTime = (d: Date) => toSofia(d).toFormat('HH:mm')
export const formatDateTime = (d: Date) => toSofia(d).toFormat('dd.MM.yyyy, HH:mm')
/** Local Sofia date + time -> UTC. Null for impossible input. */
export function sofiaToUtc(date: string, time: string): Date | null {
  const dt = DateTime.fromISO(`${date}T${time}`, { zone: ZONE })
  return dt.isValid ? dt.toUTC().toJSDate() : null
}
/** UTC bounds of a Sofia calendar day (YYYY-MM-DD); DST-safe. */
export function sofiaDay(date: string): { start: Date; end: Date } {
  const d = DateTime.fromISO(date, { zone: ZONE }).startOf('day')
  return { start: d.toJSDate(), end: d.plus({ days: 1 }).toJSDate() }
}
export const sofiaToday = (now = new Date()) => toSofia(now).toISODate()!
