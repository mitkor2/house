import 'server-only'
import { REPORT_VIEWS, type ReportViewKey } from '@/domain/report/lists'
import { z } from 'zod'
import type { ReportSnapshot } from '@/domain/report/types'
import type { Status } from '@/domain/workflow'
import { audit } from '../audit'
import type { SessionUser } from '../auth/session'
import { db } from '../db'
import { AppError, notFound } from '../errors'
import { flushMessages } from '../messaging/notify'
import { enqueue } from '../queue'
import { sendApproved } from './deliver'
import { linkExpiry } from './links'
import { loadDraft, reportDueAt } from './snapshot'

export { REPORT_VIEWS, type ReportViewKey }

const OPEN: Status[] = ['in_progress', 'returned', 'submitted', 'in_review', 'approved']
const ROW = {
  id: true, startedAt: true, submittedAt: true,
  engineer: { select: { name: true } }, reviewer: { select: { name: true } },
  request: { select: { id: true, number: true, status: true, property: { select: { city: true, district: true, address: true } } } },
  report: { select: { dueAt: true, sentAt: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true, pdfKey: true } } } },
} as const

/** The nominal deadline is the end of the day after the visit, also before a report row exists. */
const dueOf = (i: { startedAt: Date | null; submittedAt: Date | null; report: { dueAt: Date | null } | null }) => {
  const visit = i.startedAt ?? i.submittedAt
  return i.report?.dueAt ?? (visit ? reportDueAt(visit) : null)
}
export async function listReports(view: ReportViewKey, now = new Date()) {
  const rows = await db.inspection.findMany({
    where: { request: { status: { in: [...REPORT_VIEWS[view].statuses] } } }, select: ROW, take: 200,
    orderBy: view === 'sent' ? { approvedAt: { sort: 'desc', nulls: 'last' } } : { startedAt: { sort: 'asc', nulls: 'last' } },
  })
  return rows.map((i) => {
    const due = dueOf(i)
    return {
      inspectionId: i.id, number: i.request.number, status: i.request.status, engineer: i.engineer.name, reviewer: i.reviewer?.name ?? null,
      place: [i.request.property.city, i.request.property.district, i.request.property.address].filter(Boolean).join(', '),
      due, sentAt: i.report?.sentAt ?? null, overdue: !!due && due < now && OPEN.includes(i.request.status),
      version: i.report?.versions[0]?.version ?? null, pdfReady: !!i.report?.versions[0]?.pdfKey,
    }
  })
}
export async function reportCounts(): Promise<Record<ReportViewKey, number>> {
  const groups = await db.request.groupBy({ by: ['status'], where: { inspection: { isNot: null } }, _count: true })
  const n = (statuses: readonly Status[]) => groups.filter((g) => statuses.includes(g.status)).reduce((a, g) => a + g._count, 0)
  return { drafts: n(REPORT_VIEWS.drafts.statuses), review: n(REPORT_VIEWS.review.statuses), approved: n(REPORT_VIEWS.approved.statuses), sent: n(REPORT_VIEWS.sent.statuses) }
}
export async function reportDetail(inspectionId: string) {
  if (!z.uuid().safeParse(inspectionId).success) return null
  const i = await db.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      ...ROW,
      request: { select: { ...ROW.request.select, client: { select: { name: true, email: true } } } },
      report: {
        select: {
          id: true, dueAt: true, sentAt: true,
          versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, reason: true, createdAt: true, pdfKey: true, approvedById: true } },
          links: { orderBy: { createdAt: 'desc' }, select: { id: true, kind: true, label: true, createdAt: true, expiresAt: true, revokedAt: true, openedAt: true } },
        },
      },
    },
  })
  if (!i) return null
  const people = await db.user.findMany({ where: { id: { in: i.report?.versions.map((v) => v.approvedById) ?? [] } }, select: { id: true, name: true } })
  const due = dueOf(i)
  return { ...i, due, overdue: !!due && due < new Date() && OPEN.includes(i.request.status), approver: new Map(people.map((p) => [p.id, p.name])) }
}

export async function storedVersion(inspectionId: string, version: number) {
  const v = await db.reportVersion.findFirst({ where: { version, report: { inspectionId } }, select: { id: true, version: true, pdfKey: true, snapshot: true } })
  if (!v) throw notFound()
  return { ...v, snapshot: v.snapshot as unknown as ReportSnapshot }
}

const APPROVED: Status[] = ['approved', 'sent', 'closed']
/** Whether the report is still being worked on; after the approval only the stored versions count. */
export async function isDraft(inspectionId: string): Promise<boolean> {
  const i = await db.inspection.findUnique({ where: { id: inspectionId }, select: { request: { select: { status: true } } } })
  if (!i) throw notFound()
  return !APPROVED.includes(i.request.status)
}
/** The draft for a download. The caller has checked requireViewer(). */
export async function openDraft(inspectionId: string): Promise<ReportSnapshot> {
  if (!(await isDraft(inspectionId))) throw new AppError(409, 'Докладът вече е одобрен. Изтеглете одобрената версия.', 'not_allowed')
  return loadDraft(inspectionId)
}

/** "Изпрати" for an approved report that waited for an e-mail address. */
export async function sendReport(actor: SessionUser, inspectionId: string, email: string | null): Promise<void> {
  const ids = await db.$transaction(async (tx) => {
    const i = await tx.inspection.findUnique({
      where: { id: inspectionId },
      select: { report: { select: { id: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { pdfKey: true } } } }, request: { select: { status: true, clientId: true, client: { select: { email: true } } } } },
    })
    if (!i) throw notFound()
    if (!i.report || i.request.status !== 'approved') throw new AppError(409, 'Докладът не чака изпращане.', 'not_allowed')
    if (!i.report.versions[0]?.pdfKey) throw new AppError(409, 'PDF файлът още се прави. Опитайте след минута.', 'pdf_pending')
    if (email && email !== i.request.client.email) {
      await tx.client.update({ where: { id: i.request.clientId }, data: { email } })
      await audit({ actorId: actor.id, action: 'client.update', entity: 'client', entityId: i.request.clientId, details: { fields: ['email'] } }, tx)
    } else if (!email && !i.request.client.email) throw new AppError(422, 'Въведете имейл на клиента.', 'email_required')
    const sent = await sendApproved(tx, i.report.id, actor)
    if (!sent) throw new AppError(409, 'Докладът не чака изпращане.', 'not_allowed')
    return sent
  })
  await flushMessages(ids)
}
export async function retryPdf(inspectionId: string): Promise<void> {
  const v = await db.reportVersion.findFirst({ where: { report: { inspectionId } }, orderBy: { version: 'desc' }, select: { id: true, pdfKey: true } })
  if (!v || v.pdfKey) throw new AppError(409, 'Няма какво да се прави отново.', 'not_allowed')
  await enqueue('report.pdf', { reportVersionId: v.id })
}
export async function revokeLink(actorId: string, linkId: string): Promise<void> {
  const { count } = await db.reportLink.updateMany({ where: { id: linkId, revokedAt: null }, data: { revokedAt: new Date() } })
  if (!count) throw notFound()
  await audit({ actorId, action: 'report.link_revoked', entity: 'report_link', entityId: linkId })
}
export async function extendLink(actorId: string, linkId: string): Promise<void> {
  const link = await db.reportLink.findUnique({ where: { id: linkId }, select: { kind: true, reportId: true, revokedAt: true } })
  if (!link || link.revokedAt) throw notFound()
  let expiresAt: Date | null = await linkExpiry()
  if (link.kind === 'share') {
    // A shared link never outlives the client's own one (D36).
    const own = await db.reportLink.findFirst({ where: { reportId: link.reportId, kind: 'client', revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' }, select: { expiresAt: true } })
    if (!own) throw new AppError(409, 'Личният линк на клиента не е активен. Първо удължете него.', 'client_link_closed')
    expiresAt = own.expiresAt
  }
  const { count } = await db.reportLink.updateMany({ where: { id: linkId, revokedAt: null }, data: { expiresAt } })
  if (!count) throw notFound()
  await audit({ actorId, action: 'report.link_extended', entity: 'report_link', entityId: linkId })
}
