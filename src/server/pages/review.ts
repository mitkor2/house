import 'server-only'
import { db } from '../db'
import { loadInspectionView, loadTemplates } from '../findings/view'
import { approvalBlockers } from '../review'

/** The caller has checked assertCanOpenReview(). */
export async function reviewPage(inspectionId: string) {
  const [view, templates, blockers] = await Promise.all([loadInspectionView(inspectionId), loadTemplates(), approvalBlockers(db, inspectionId)])
  return { view, templates, blockers }
}
