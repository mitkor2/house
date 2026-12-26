import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { db, type Tx } from './db'

/** details: ids, statuses and changed field names only. No names, phones, addresses. */
export async function audit(
  entry: { actorId: string | null; action: string; entity: string; entityId?: string | null; details?: Prisma.InputJsonObject },
  tx: Tx = db,
) {
  await tx.auditLog.create({ data: { ...entry, entityId: entry.entityId ?? null, details: entry.details ?? {} } })
}
