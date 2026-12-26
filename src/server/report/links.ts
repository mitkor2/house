import 'server-only'
import type { LinkKind } from '@/generated/prisma/client'
import type { Tx } from '../db'

/** OWNER: report agent. Mints a random token, stores only its hash, returns the absolute URL once. */
export async function createReportLink(_tx: Tx, _a: { reportId: string; kind: LinkKind; label?: string }): Promise<{ linkId: string; url: string }> { throw new Error('not implemented') }
