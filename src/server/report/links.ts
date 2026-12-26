import 'server-only'
import type { LinkKind } from '@/generated/prisma/client'
import type { ReportSnapshot } from '@/domain/report/types'
import { hashToken, newToken } from '../crypto'
import { db, type Tx } from '../db'
import { env } from '../env'
import { hit } from '../rate-limit'
import { getSetting } from '../settings'

const DAY = 24 * 3600_000
export const linkExpiry = async (tx: Tx = db) => new Date(Date.now() + (await getSetting('reportLinkDays', tx)) * DAY)

/** Mints a random token, stores only its hash, returns the absolute URL once. */
export async function createReportLink(tx: Tx, a: { reportId: string; kind: LinkKind; label?: string }): Promise<{ linkId: string; url: string }> {
  const token = newToken()
  const link = await tx.reportLink.create({
    data: { reportId: a.reportId, kind: a.kind, label: a.label?.trim() || null, tokenHash: hashToken(token), expiresAt: await linkExpiry(tx) },
    select: { id: true },
  })
  return { linkId: link.id, url: `${env().APP_URL.replace(/\/$/, '')}/r/${token}` }
}

/**
 * The version a client may open: the newest one with a stored PDF that existed when the report was last sent.
 * An approved but unsent correction stays invisible, and before the first sending there is nothing to show.
 */
export async function sentVersion(reportId: string, tx: Tx = db) {
  const report = await tx.report.findUnique({ where: { id: reportId }, select: { sentAt: true } })
  if (!report?.sentAt) return null
  const v = await tx.reportVersion.findFirst({
    where: { reportId, pdfKey: { not: null }, createdAt: { lte: report.sentAt } }, orderBy: { version: 'desc' },
    select: { id: true, version: true, snapshot: true, pdfKey: true },
  })
  return v && { id: v.id, version: v.version, pdfKey: v.pdfKey!, snapshot: v.snapshot as unknown as ReportSnapshot }
}
export type OpenedLink = { linkId: string; reportId: string; kind: LinkKind; expiresAt: Date | null; version: NonNullable<Awaited<ReturnType<typeof sentVersion>>> }

/** Null for wrong, expired, revoked and not-yet-sent alike, so a visitor learns nothing. */
export async function openReportLink(token: string): Promise<OpenedLink | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const link = await db.reportLink.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, reportId: true, kind: true, expiresAt: true, revokedAt: true, openedAt: true } })
  if (!link || link.revokedAt || (link.expiresAt && link.expiresAt <= new Date())) return null
  // Pictures come through here too, so the window is wide.
  if (!(await hit('report-link', link.id, 600, 300))) return null
  const version = await sentVersion(link.reportId)
  if (!version) return null
  if (!link.openedAt) await db.reportLink.updateMany({ where: { id: link.id, openedAt: null }, data: { openedAt: new Date() } })
  return { linkId: link.id, reportId: link.reportId, kind: link.kind, expiresAt: link.expiresAt, version }
}
export type ShareRow = { id: string; label: string | null; createdAt: Date; openedAt: Date | null; expiresAt: Date | null }
/** Active share links; only for a visitor who holds a client link. */
export const listShares = (reportId: string): Promise<ShareRow[]> =>
  db.reportLink.findMany({
    where: { reportId, kind: 'share', revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { createdAt: 'desc' },
    select: { id: true, label: true, createdAt: true, openedAt: true, expiresAt: true },
  })
