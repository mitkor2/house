import type { Status } from '../workflow'

export const REPORT_VIEWS = {
  drafts: { label: 'Чернови', statuses: ['in_progress', 'returned'] },
  review: { label: 'За проверка', statuses: ['submitted', 'in_review'] },
  approved: { label: 'За изпращане', statuses: ['approved'] },
  sent: { label: 'Изпратени', statuses: ['sent', 'closed'] },
} as const satisfies Record<string, { label: string; statuses: Status[] }>
export type ReportViewKey = keyof typeof REPORT_VIEWS
