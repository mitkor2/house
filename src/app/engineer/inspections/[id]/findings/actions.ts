'use server'
import { z } from 'zod'
import { requireUser } from '@/server/auth/session'
import { action, type ActionResult } from '@/server/errors'
import { addManualFinding, dismissFinding, placeOnPlan, restoreFinding, updateFinding, type FindingPatch, type manualFinding } from '@/server/findings/edit'
import { submitInspection } from '@/server/inspections/submit'

const id = (s: string) => z.uuid().parse(s)
/** Ownership and state are checked inside each call, under the inspection lock. */
export async function saveFinding(inspectionId: string, findingId: string, patch: FindingPatch): Promise<ActionResult> {
  return action(async () => { await updateFinding(await requireUser('engineer'), 'engineer', id(inspectionId), id(findingId), patch); return undefined })
}
export async function dismiss(inspectionId: string, findingId: string, reason: string): Promise<ActionResult> {
  return action(async () => { await dismissFinding(await requireUser('engineer'), id(inspectionId), id(findingId), reason); return undefined })
}
export async function restore(inspectionId: string, findingId: string): Promise<ActionResult> {
  return action(async () => { await restoreFinding(await requireUser('engineer'), id(inspectionId), id(findingId)); return undefined })
}
export async function addFinding(inspectionId: string, finding: z.input<typeof manualFinding>): Promise<ActionResult> {
  return action(async () => { await addManualFinding(await requireUser('engineer'), id(inspectionId), finding); return undefined })
}
export async function place(inspectionId: string, findingId: string, planId: string, point: { x: number; y: number } | null): Promise<ActionResult> {
  return action(async () => { await placeOnPlan(await requireUser('engineer'), id(inspectionId), id(findingId), id(planId), point); return undefined })
}
export async function submit(inspectionId: string, confirmedMissing: string[]): Promise<ActionResult> {
  return action(async () => {
    await submitInspection(await requireUser('engineer'), id(inspectionId), { confirmedMissing: z.array(z.string().max(120)).max(2000).parse(confirmedMissing) })
    return undefined
  })
}
