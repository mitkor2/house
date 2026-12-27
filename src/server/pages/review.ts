import 'server-only'
import { db } from '../db'
import { loadInspectionView, loadTemplates } from '../findings/view'
import { approvalBlockers, reviewQueue } from '../review'

export async function reviewLists() {
  const [queue, done] = await Promise.all([reviewQueue(['submitted', 'in_review']), reviewQueue(['approved', 'sent', 'closed'], 20)])
  return { queue, done }
}

/** The caller has checked assertCanOpenReview(). */
export async function reviewPage(inspectionId: string) {
  const [view, templates, blockers] = await Promise.all([loadInspectionView(inspectionId), loadTemplates(), approvalBlockers(db, inspectionId)])
  return { view, templates, blockers }
}
