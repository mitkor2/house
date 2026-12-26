import { sofiaDay, sofiaToUtc, toSofia } from './time'

export type WorkingHours = { days: number[]; from: string; to: string }
export type DayPart = 'morning' | 'noon' | 'afternoon'
export type PreferredSlot = { date: string; part: DayPart }
export type Span = { startsAt: Date; blockedUntil: Date }

const MIN = 60_000
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h! * 60 + (m || 0)
}
/** morning < 12:00 <= noon < 15:00 <= afternoon (start of the visit, Sofia time). */
export function dayPart(time: string): DayPart {
  const m = minutes(time)
  return m < 720 ? 'morning' : m < 900 ? 'noon' : 'afternoon'
}
export const visitEnd = (startsAt: Date, durationMin: number) => new Date(startsAt.getTime() + durationMin * MIN)

/** Like sofiaToUtc, but null for an hour that the clock change skips. */
export function visitStart(date: string, time: string): Date | null {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? sofiaToUtc(date, time) : null
  return d && toSofia(d).toFormat("yyyy-MM-dd'T'HH:mm") === `${date}T${time}` ? d : null
}
/** The visit itself must fit; travel afterwards may run past closing time. */
export function isWithinWorkingHours(startsAt: Date, endsAt: Date, wh: WorkingHours): boolean {
  const s = toSofia(startsAt), e = toSofia(endsAt)
  return s.toISODate() === e.toISODate() && wh.days.includes(s.weekday)
    && s.hour * 60 + s.minute >= minutes(wh.from) && e.hour * 60 + e.minute <= minutes(wh.to)
}
/** Half-open spans that include travel time, exactly like the DB constraint. */
export const overlaps = (a: Span, b: Span) => a.startsAt < b.blockedUntil && b.startsAt < a.blockedUntil

export type Slot = { time: string; startsAt: Date; part: DayPart; state: 'free' | 'busy' | 'past' }
/** Every start inside working hours for one engineer and one Sofia day. Empty on a day off. */
export function daySlots(a: { date: string; durationMin: number; travelMin: number; workingHours: WorkingHours; busy: Span[]; now: Date; stepMin?: number }): Slot[] {
  const { start } = sofiaDay(a.date)
  if (!a.workingHours.days.includes(toSofia(start).weekday)) return []
  const out: Slot[] = []
  for (let m = minutes(a.workingHours.from); m + a.durationMin <= minutes(a.workingHours.to); m += a.stepMin ?? 30) {
    const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const startsAt = visitStart(a.date, time)
    if (!startsAt) continue
    const span = { startsAt, blockedUntil: visitEnd(startsAt, a.durationMin + a.travelMin) }
    out.push({ time, startsAt, part: dayPart(time), state: startsAt <= a.now ? 'past' : a.busy.some((b) => overlaps(span, b)) ? 'busy' : 'free' })
  }
  return out
}
