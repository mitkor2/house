import 'server-only'
import { audit } from '../audit'
import { db } from '../db'
import { AppError, notFound } from '../errors'
import { enforce } from '../rate-limit'
import { createReportLink, openReportLink } from './links'

const MAX_SHARES = 20
/** Holding a client link is the only right to share; a share link gets the same answer as a wrong one. */
async function clientLink(token: string) {
  const link = await openReportLink(token)
  if (link?.kind !== 'client') throw notFound()
  return link
}
export async function createShare(token: string, label: string): Promise<{ linkId: string; url: string }> {
  const own = await clientLink(token)
  await enforce('report-share', own.reportId, 20, 3600)
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM reports WHERE id = ${own.reportId}::uuid FOR UPDATE`
    if ((await tx.reportLink.count({ where: { reportId: own.reportId, kind: 'share', revokedAt: null } })) >= MAX_SHARES) throw new AppError(409, 'Имате твърде много активни линкове. Спрете някой от тях.', 'too_many')
    const made = await createReportLink(tx, { reportId: own.reportId, kind: 'share', label })
    // A shared link never outlives the link it was made from.
    if (own.expiresAt) await tx.reportLink.updateMany({ where: { id: made.linkId, expiresAt: { gt: own.expiresAt } }, data: { expiresAt: own.expiresAt } })
    await audit({ actorId: null, action: 'report.share', entity: 'report_link', entityId: made.linkId }, tx)
    return made
  })
}
export async function revokeShare(token: string, linkId: string): Promise<void> {
  const own = await clientLink(token)
  const { count } = await db.reportLink.updateMany({ where: { id: linkId, reportId: own.reportId, kind: 'share', revokedAt: null }, data: { revokedAt: new Date() } })
  if (!count) throw notFound()
  await audit({ actorId: null, action: 'report.share_revoked', entity: 'report_link', entityId: linkId })
}
