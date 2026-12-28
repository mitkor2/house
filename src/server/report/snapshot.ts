import 'server-only'
import { DateTime } from 'luxon'
import { buildReport } from '@/domain/report/build'
import type { ReportSnapshot } from '@/domain/report/types'
import { ZONE } from '@/domain/time'
import { db, type Tx } from '../db'
import { notFound } from '../errors'
import { loadInspectionInput } from '../inspections/load'
import { getSetting } from '../settings'

/** The report is due by the end of the next Sofia day after the visit. */
export const reportDueAt = (visit: Date) => DateTime.fromJSDate(visit, { zone: ZONE }).plus({ days: 1 }).endOf('day').toJSDate()

/** Loads exactly the columns a client may see; no fees, partner, contacts or internal notes are ever selected. */
export async function loadReportSnapshot(
  inspectionId: string,
  meta: { version: number; versionReason: string | null; issuedAt: Date; reviewerName?: string },
  tx: Tx = db,
): Promise<ReportSnapshot> {
  const i = await tx.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      packageLevel: true, summary: true, planPhotoId: true, textOverrides: true, startedAt: true, submittedAt: true, createdAt: true,
      engineer: { select: { name: true } },
      reviewer: { select: { name: true } },
      report: { select: { number: true } },
      request: {
        select: {
          number: true,
          property: { select: { areaDm2: true, city: true, district: true, address: true } },
          appointments: { where: { status: 'active' }, select: { startsAt: true } },
        },
      },
      findings: {
        orderBy: { dedupeKey: 'asc' },
        select: {
          dedupeKey: true, scope: true, questionKey: true, ruleKey: true, entryId: true, title: true, observed: true, measurement: true, recommendation: true,
          specialist: true, due: true, severity: true, sortOrder: true, active: true, planX: true, planY: true,
          photos: { orderBy: [{ sortOrder: 'asc' }, { photoId: 'asc' }], select: { photoId: true } },
        },
      },
      photos: {
        where: { deletedAt: null }, orderBy: [{ takenAt: 'asc' }, { id: 'asc' }],
        select: { id: true, scope: true, questionKey: true, entryId: true, reportKey: true, annotatedKey: true, caption: true, width: true, height: true },
      },
    },
  })
  if (!i) throw notFound()
  const input = await loadInspectionInput(inspectionId, tx)
  const pack = await tx.package.findUnique({ where: { level: i.packageLevel }, select: { name: true } })
  return buildReport({
    number: i.report?.number ?? i.request.number, version: meta.version, versionReason: meta.versionReason, issuedAt: meta.issuedAt,
    inspectedAt: i.startedAt ?? i.request.appointments[0]?.startsAt ?? i.submittedAt ?? i.createdAt,
    input, packageName: pack?.name ?? '', property: i.request.property,
    engineerName: i.engineer.name, reviewerName: meta.reviewerName ?? i.reviewer?.name ?? '',
    company: await getSetting('company', tx), scopeText: await getSetting('reportScopeText', tx),
    summary: i.summary, textOverrides: i.textOverrides as Record<string, string>, planPhotoId: i.planPhotoId,
    findings: i.findings.map(({ photos, ...f }) => ({ ...f, photoIds: photos.map((p) => p.photoId) })),
    photos: i.photos.map(({ reportKey, annotatedKey, ...p }) => ({ ...p, storageKey: annotatedKey ?? reportKey })),
  })
}
/** What the report would look like if it were approved now. Nobody has approved it, so that name stays empty. */
export async function loadDraft(inspectionId: string): Promise<ReportSnapshot> {
  const last = await db.reportVersion.findFirst({ where: { report: { inspectionId } }, orderBy: { version: 'desc' }, select: { version: true } })
  return loadReportSnapshot(inspectionId, { version: (last?.version ?? 0) + 1, versionReason: null, issuedAt: new Date(), reviewerName: '' })
}
