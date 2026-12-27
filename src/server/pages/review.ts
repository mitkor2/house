import 'server-only'
import { db } from '../db'
import type { StaffUser } from '../findings/access'
import { loadInspectionView, loadTemplates } from '../findings/view'
import { approvalBlockers, reviewQueue } from '../review'

export async function reviewLists(user: StaffUser) {
  const [queue, done] = await Promise.all([reviewQueue(user, ['submitted', 'in_review']), reviewQueue(user, ['approved', 'sent', 'closed'], 20)])
  return { queue, done }
}

/** The caller has checked assertCanOpenReview(). */
export async function reviewPage(inspectionId: string) {
  const [view, templates, blockers] = await Promise.all([loadInspectionView(inspectionId), loadTemplates(), approvalBlockers(db, inspectionId)])
  return { view, templates, blockers }
}
