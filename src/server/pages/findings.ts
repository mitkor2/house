import 'server-only'
import { db } from '../db'
import { AppError } from '../errors'
import { recalculateFindings } from '../findings'
import { engineerEdits, type StaffUser } from '../findings/access'

/** Suggestions always match the answers the server has now. Idempotent, writes only what changed; nothing when the inspection was handed in meanwhile. */
export async function refreshFindings(user: StaffUser, inspectionId: string): Promise<void> {
  await db.$transaction(async (tx) => { await engineerEdits(tx, user, inspectionId); await recalculateFindings(tx, inspectionId) }, { timeout: 20_000 })
    .catch((e: unknown) => { if (!(e instanceof AppError && e.code === 'wrong_state')) throw e })
}
