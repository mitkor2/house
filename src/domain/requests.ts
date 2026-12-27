import { z } from 'zod'
import { DAY_PART_LABEL } from './labels'
import { toSofia } from './time'
import { TRANSITIONS, type Status } from './workflow'

export const STATUSES: Status[] = [
  'new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled',
]
/** Everything that can still be cancelled, i.e. not approved yet. */
export const BEFORE_APPROVAL = STATUSES.filter((s) => TRANSITIONS[s]?.cancelled)
/** The visit has no confirmed hour yet: the phase in which unanswered calls are counted. */
export const TO_CALL: Status[] = ['new', 'calling', 'no_answer']
/** The inspection has not started, so package and price may still change. */
export const BEFORE_VISIT: Status[] = [...TO_CALL, 'scheduled']
export const CLIENTS_PER_PAGE = 50
/** What the client sees on the tracking page; the stage is an index here. */
export const TRACK_STEPS = ['Заявка', 'Обаждане', 'Уговорен час', 'Оглед', 'Проверка на доклада', 'Доклад'] as const
/** The report is due by the end of the day after the visit, unless a due time is set on it. */
export function reportDue(row: { inspection: { report: { dueAt: Date | null } | null } | null; appointments: { startsAt: Date }[] }): Date | null {
  const visit = row.appointments[0]?.startsAt
  return row.inspection?.report?.dueAt ?? (visit ? toSofia(visit).startOf('day').plus({ days: 2 }).toJSDate() : null)
}
/** This many unanswered calls send the request to „За решение“. */
export const NO_ANSWER_LIMIT = 3

const slots = z.array(z.object({ date: z.iso.date(), part: z.enum(['morning', 'noon', 'afternoon']) }))
export type PreferredSlot = z.infer<typeof slots>[number]
/** Reads requests.preferred_slots; unknown shapes give an empty list instead of a crash. */
export const parseSlots = (json: unknown): PreferredSlot[] => slots.safeParse(json).data ?? []
export const slotLabel = (s: PreferredSlot) => `${s.date.split('-').reverse().join('.')}, ${DAY_PART_LABEL[s.part].toLowerCase()}`

/**
 * What a typed phone fragment could look like inside a stored +359… number; null when the text is not phone-like.
 * "0877 19", "877-19", "+359 877 19" and "0035987719" all find the same number.
 */
export function phoneFragments(q: string): string[] | null {
  if (!/^\+?[\d\s\-./()]+$/.test(q.trim())) return null
  const digits = q.replace(/\D/g, '')
  if (digits.length < 3) return null
  const local = digits.replace(/^(?:00359|359)?0?/, '')
  return [...new Set([digits, local])].filter((d) => d.length >= 3)
}
