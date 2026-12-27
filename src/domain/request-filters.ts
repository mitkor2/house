import { z } from 'zod'
import type { Status } from './workflow'

/** The three lists of /admin/requests. „Всички“ has every state, newest first. */
export const REQUEST_TABS = {
  call: { label: 'За обаждане', statuses: ['new', 'calling', 'no_answer'] },
  visits: { label: 'Насрочени', statuses: ['scheduled', 'in_progress'] },
  all: { label: 'Всички', statuses: null },
} as const satisfies Record<string, { label: string; statuses: Status[] | null }>
export type RequestTab = keyof typeof REQUEST_TABS

/** Query string of /admin/requests. Anything malformed is ignored rather than refused. A search looks everywhere. */
export const filtersSchema = z.object({
  q: z.string().trim().max(100).catch('').default(''),
  tab: z.enum(Object.keys(REQUEST_TABS) as [RequestTab, ...RequestTab[]]).catch('call').default('call'),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
}).transform((f) => (f.q ? { ...f, tab: 'all' as const } : f))
export type Filters = z.infer<typeof filtersSchema>

/** Calls to make: promised hours that have come, then the rest with the newest first, then promises for later. */
export function callOrder<T extends { callAt: Date | null; createdAt: Date }>(rows: T[], now: Date): T[] {
  const group = (r: T) => (!r.callAt ? 1 : r.callAt <= now ? 0 : 2)
  return rows.toSorted((a, b) => group(a) - group(b) || (a.callAt && b.callAt ? a.callAt.getTime() - b.callAt.getTime() : b.createdAt.getTime() - a.createdAt.getTime()))
}
