import 'server-only'
import type { Tx } from '../db'

/** OWNER: findings agent. Upserts suggestions by dedupeKey; keeps fields people edited; deactivates stale ones. Idempotent. */
export async function recalculateFindings(_tx: Tx, _inspectionId: string): Promise<void> { throw new Error('not implemented') }
/** Called by the sync API. `id` comes from the device: repeating the call changes nothing. */
export async function createManualFinding(
  _tx: Tx,
  _f: { id: string; inspectionId: string; scope: string; questionKey: string | null; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] },
): Promise<void> { throw new Error('not implemented') }
