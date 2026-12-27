import { z } from 'zod'
import { STATUSES } from './requests'
import type { Status } from './workflow'

const flag = z.literal('1').optional().catch(undefined)
/** Query string of /admin/requests. Anything malformed is ignored rather than refused. */
export const filtersSchema = z.object({
  q: z.string().trim().max(100).catch('').default(''),
  status: z.enum(STATUSES as [Status, ...Status[]]).optional().catch(undefined),
  /** a package id or 'none' = the client asked for advice */
  package: z.union([z.uuid(), z.literal('none')]).optional().catch(undefined),
  /** a partner id, 'any' or 'none' */
  partner: z.union([z.uuid(), z.enum(['any', 'none'])]).optional().catch(undefined),
  region: flag,
  duplicate: flag,
  decision: flag,
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  view: z.enum(['table', 'board']).catch('table').default('table'),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
})
export type Filters = z.infer<typeof filtersSchema>
