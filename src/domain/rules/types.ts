import type { AnswerRecord, Severity } from '../checklist/types'
import type { InspectionInput } from '../checklist/visibility'

/**
 * Contract: suggestFindings(input: InspectionInput): SuggestedFinding[]  (src/domain/rules/index.ts)
 * Pure. Looks only at visible questions. severity 'info' is a note in the report, never a defect.
 */
export type SuggestedFinding = {
  /** `${scope}|${questionKey}|${ruleKey ?? 'answer'}` plus `|${entryId}` for repeater rows */
  dedupeKey: string
  scope: string
  questionKey: string
  ruleKey: string | null
  entryId: string | null
  source: 'rule' | 'answer'
  title: string
  observed: string
  measurement: string | null
  severity: Severity
  /** Only for rules with confirmed: true. */
  norm: string | null
}
export type { AnswerRecord, InspectionInput }
