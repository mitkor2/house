import { visitStart } from '@/domain/schedule'
import type { Status } from '@/domain/workflow'
import type { SessionUser } from '@/server/auth/session'
import { db } from '@/server/db'
import { createRequest, createUser } from './factory'

export async function sessionFor(...roles: ('admin' | 'engineer' | 'reviewer')[]): Promise<SessionUser> {
  const u = await createUser(...roles)
  return { id: u.id, name: u.name, email: u.email, roles }
}
/** 2031-01-07 is a Tuesday. */
export const hour = (time: string, date = '2031-01-07') => visitStart(date, time)!

/** A request with every kind of money and internal note filled in: 7777 and "СЕКРЕТ" must never leave. */
export async function requestReady(o: { status?: Status; email?: string | null; address?: string } = {}) {
  const pkg = await db.package.upsert({ where: { level: 'detailed' }, update: {}, create: { level: 'detailed', name: 'Детайлна', audience: '-', durationLabel: '-', durationMin: 120, includes: [], sortOrder: 2 } })
  const r = await createRequest()
  await db.client.update({ where: { id: r.clientId }, data: { email: o.email === undefined ? `c-${r.id}@client.invalid` : o.email } })
  await db.property.update({ where: { id: r.propertyId }, data: { address: o.address ?? 'ул. Измислена 12', district: 'Лозенец' } })
  await db.request.update({
    where: { id: r.id },
    data: { status: o.status ?? 'calling', packageId: pkg.id, netCents: 7777, vatRateBp: 2000, grossCents: 9332, engineerFeeCents: null, partnerDiscountCents: 7777, internalNote: 'СЕКРЕТ', clientNote: 'Бележка на клиента' },
  })
  return db.request.findUniqueOrThrow({ where: { id: r.id }, include: { client: true, property: true } })
}
export async function inspectionFor(requestId: string, engineerId: string, over: { startedAt?: Date; reviewerId?: string } = {}) {
  const v = (await db.checklistVersion.findFirst()) ?? (await db.checklistVersion.create({ data: { label: 'test', content: {}, publishedAt: new Date() } }))
  return db.inspection.create({ data: { requestId, engineerId, checklistVersionId: v.id, packageLevel: 'detailed', context: {}, ...over } })
}
export async function reportFor(inspectionId: string, approvedById: string, versions = 1) {
  const report = await db.report.create({ data: { inspectionId, number: `R-${inspectionId.slice(0, 13)}` } })
  const rows = []
  for (let version = 1; version <= versions; version++)
    rows.push(await db.reportVersion.create({ data: { reportId: report.id, version, snapshot: { number: 'x', plan: { photo: { storageKey: 'k/secret.jpg' } } }, snapshotSha: 'x', approvedById, pdfKey: `pdf/${inspectionId}-${version}.pdf` } }))
  return { report, versions: rows }
}
