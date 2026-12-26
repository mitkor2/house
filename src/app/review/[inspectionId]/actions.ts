'use server'
import { z } from 'zod'
import { requireUser } from '@/server/auth/session'
import { action, type ActionResult } from '@/server/errors'
import { updateFinding, type FindingPatch } from '@/server/findings/edit'
import { approveInspection, reopenForCorrection, returnToEngineer, saveSummary, startReview } from '@/server/review'

const id = (s: string) => z.uuid().parse(s)
/** State, assignment and „not the engineer“ are checked inside each call, under the inspection lock. */
export async function start(inspectionId: string): Promise<ActionResult> {
  return action(async () => { await startReview(await requireUser('reviewer'), id(inspectionId)); return undefined })
}
export async function saveFinding(inspectionId: string, findingId: string, patch: FindingPatch): Promise<ActionResult> {
  return action(async () => { await updateFinding(await requireUser('reviewer'), 'reviewer', id(inspectionId), id(findingId), patch); return undefined })
}
export async function summary(inspectionId: string, text: string, confirm: boolean): Promise<ActionResult> {
  return action(async () => { await saveSummary(await requireUser('reviewer'), id(inspectionId), text, confirm === true); return undefined })
}
export async function sendBack(inspectionId: string, note: string): Promise<ActionResult> {
  return action(async () => { await returnToEngineer(await requireUser('reviewer'), id(inspectionId), note); return undefined })
}
export async function approve(inspectionId: string): Promise<ActionResult> {
  return action(async () => { await approveInspection(await requireUser('reviewer'), id(inspectionId)); return undefined })
}
export async function reopen(inspectionId: string, reason: string): Promise<ActionResult> {
  return action(async () => { await reopenForCorrection(await requireUser('reviewer'), id(inspectionId), reason); return undefined })
}
