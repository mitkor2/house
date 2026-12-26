import 'server-only'
import type { Tx } from '../db'

/** OWNER: report agent. Called by the approve action in the same transaction as in_review -> approved. Caller enqueues 'report.pdf' after commit. */
export async function createReportVersion(_tx: Tx, _a: { inspectionId: string; approvedById: string; reason: string | null }): Promise<{ reportVersionId: string; version: number }> { throw new Error('not implemented') }
