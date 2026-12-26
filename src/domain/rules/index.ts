import type { InspectionInput, SuggestedFinding } from './types'

/** OWNER: findings agent. Pure: (answers, property, parameters) -> suggested findings. */
export function suggestFindings(_input: InspectionInput): SuggestedFinding[] { throw new Error('not implemented') }
