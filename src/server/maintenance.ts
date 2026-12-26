import 'server-only'
import { DateTime } from 'luxon'
import { STATUS_LABEL } from '@/domain/labels'
import { ZONE } from '@/domain/time'
import { audit } from './audit'
import type { SessionUser } from './auth/session'
import { db, type Tx } from './db'
import { AppError, forbidden, notFound } from './errors'
import { log } from './log'
import { ERASED } from './requests/access'
import { getSetting } from './settings'
import { storage } from './storage'

export const ERASED_NAME = 'Изтрити данни'
/** Nothing is running and nothing is waiting for the client. */
const FINISHED = ['sent', 'closed', 'cancelled'] as const

/** Nightly job: expired sessions and counters, then retention by setting `retentionMonths` (null = keep everything). */
export async function nightly(now: Date = new Date()): Promise<void> {
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } })
  await db.rateLimit.deleteMany({ where: { windowEndsAt: { lt: now } } })

  const months = await getSetting('retentionMonths')
  if (months === null) return
  const cutoff = DateTime.fromJSDate(now, { zone: ZONE }).minus({ months }).toJSDate()
  const expired = { status: { in: [...FINISHED] }, createdAt: { lt: cutoff }, events: { none: { createdAt: { gte: cutoff } } } }
  const clients = await db.client.findMany({ where: { anonymizedAt: null, requests: { some: expired } }, select: { id: true } })
  let failed = 0
  for (const { id } of clients) {
    try {
      await db.$transaction(async (tx) => {
        await lockClient(tx, id)
        const due = await tx.request.findMany({ where: { clientId: id, ...expired, NOT: { trackTokenHash: { startsWith: ERASED } } }, select: { id: true } })
        const requestIds = due.map((r) => r.id)
        if (requestIds.length) await eraseRequests(tx, requestIds)
        const kept = await tx.request.count({ where: { clientId: id, NOT: { trackTokenHash: { startsWith: ERASED } } } })
        if (!kept) await anonymise(tx, id)
        if (requestIds.length || !kept) await audit({ actorId: null, action: 'privacy.retention', entity: 'client', entityId: id, details: { requestIds, clientErased: !kept } }, tx)
      }, { timeout: 120_000, maxWait: 10_000 })
    } catch (e) {
      failed++
      log.error({ err: e, clientId: id }, 'retention failed')
    }
  }
  if (failed) throw new Error('retention incomplete')
}

/** Erases one client on request. Refused while a request is still being worked on. */
export async function eraseClient(clientId: string, actor: SessionUser): Promise<void> {
  if (!actor.roles.includes('admin')) throw forbidden()
  await db.$transaction(async (tx) => {
    const client = await lockClient(tx, clientId)
    if (client.anonymizedAt) throw new AppError(409, 'Данните на този клиент вече са изтрити.', 'already_erased')
    const requests = await tx.request.findMany({ where: { clientId }, select: { id: true, number: true, status: true } })
    const open = requests.filter((r) => !(FINISHED as readonly string[]).includes(r.status))
    if (open.length) throw new AppError(409, `Има незавършени заявки: ${open.map((r) => r.number).join(', ')}. Първо ги приключете или откажете.`, 'open_requests')
    await eraseRequests(tx, requests.map((r) => r.id))
    await anonymise(tx, clientId)
    await audit({ actorId: actor.id, action: 'privacy.erased', entity: 'client', entityId: clientId, details: { requestIds: requests.map((r) => r.id) } }, tx)
  }, { timeout: 120_000, maxWait: 10_000 })
}

async function lockClient(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM clients WHERE id = ${id}::uuid FOR UPDATE`
  const c = await tx.client.findUnique({ where: { id }, select: { anonymizedAt: true } })
  if (!c) throw notFound()
  return c
}
const anonymise = (tx: Tx, id: string) =>
  tx.client.update({ where: { id }, data: { name: ERASED_NAME, phone: `${ERASED}${id}`, email: null, anonymizedAt: new Date() } })

/**
 * Keeps what the statistics need (numbers, dates, statuses, district, price) and removes the rest. Files go last but
 * before the commit: if the store fails, everything rolls back and the keys are still known for the next attempt.
 */
async function eraseRequests(tx: Tx, requestIds: string[]) {
  const requests = await tx.request.findMany({ where: { id: { in: requestIds } }, select: { id: true, propertyId: true, inspection: { select: { id: true } } } })
  const inspectionIds = requests.flatMap((r) => (r.inspection ? [r.inspection.id] : []))
  const photos = await tx.photo.findMany({ where: { inspectionId: { in: inspectionIds } }, select: { originalKey: true, reportKey: true, annotatedKey: true } })
  const reports = await tx.report.findMany({ where: { inspectionId: { in: inspectionIds } }, select: { id: true } })
  const versions = await tx.reportVersion.findMany({ where: { report: { inspectionId: { in: inspectionIds } } }, select: { pdfKey: true } })
  const keys = [...new Set([...photos.flatMap((p) => [p.originalKey, p.reportKey, p.annotatedKey]), ...versions.map((v) => v.pdfKey)].filter((k): k is string => !!k))]

  await tx.$executeRaw`SET LOCAL hc.erasure = 'on'`
  const ofInspection = { where: { inspectionId: { in: inspectionIds } } }
  const ofReport = { where: { report: { inspectionId: { in: inspectionIds } } } }
  await tx.reportLink.deleteMany(ofReport)
  await tx.reportVersion.deleteMany(ofReport)
  await tx.$executeRaw`SET LOCAL hc.erasure = 'off'`
  await tx.finding.deleteMany(ofInspection)
  await tx.photo.deleteMany(ofInspection)
  await tx.measurement.deleteMany(ofInspection)
  await tx.answer.deleteMany(ofInspection)
  await tx.inspectionRoom.deleteMany(ofInspection)
  await tx.syncOp.deleteMany(ofInspection)
  await tx.inspection.updateMany({ where: { id: { in: inspectionIds } }, data: { summary: null, returnNote: null, planPhotoId: null, textOverrides: {} } })

  await tx.property.updateMany({ where: { id: { in: requests.map((r) => r.propertyId) } }, data: { address: null, entranceBell: null, accessPerson: null, parkingNote: null, listingUrl: null } })
  const ofRequest = { requestId: { in: requestIds } }
  await tx.requestEvent.updateMany({ where: ofRequest, data: { note: null } })
  await tx.callAttempt.updateMany({ where: ofRequest, data: { note: null } })
  await tx.messageLog.updateMany({ where: { ...ofRequest, status: 'queued' }, data: { status: 'failed' } })
  await tx.messageLog.updateMany({ where: ofRequest, data: { recipient: '', subject: null, body: '', error: null, dedupeKey: null } })
  for (const id of requestIds)
    // Replacing the hash also stops the tracking link.
    await tx.request.update({ where: { id }, data: { clientNote: null, internalNote: null, cancelReason: null, callTime: null, preferredSlots: [], trackTokenHash: `${ERASED}${id}` } })

  const s = storage()
  // Whole folders: earlier marked copies and interrupted uploads are not in any row.
  for (const prefix of [...inspectionIds.map((id) => `inspections/${id}/`), ...reports.map((r) => `reports/${r.id}/`)]) await s.deletePrefix(prefix)
  for (let i = 0; i < keys.length; i += 10) await Promise.all(keys.slice(i, i + 10).map((k) => s.delete(k)))
}

/** Everything we hold about a client, for a download. No fees, discounts, internal notes or storage paths. */
export async function exportClient(clientId: string) {
  const c = await db.client.findUnique({
    where: { id: clientId },
    select: {
      name: true, phone: true, email: true, createdAt: true, anonymizedAt: true,
      requests: {
        orderBy: { createdAt: 'asc' },
        select: {
          number: true, status: true, createdAt: true, grossCents: true, vatRateBp: true, preferredSlots: true, asap: true, signingDeadline: true, accessBy: true,
          callTime: true, contactRole: true, clientNote: true, consentAt: true, consentVersion: true, package: { select: { name: true } },
          property: { omit: { id: true } },
          appointments: { orderBy: { createdAt: 'asc' }, select: { startsAt: true, endsAt: true, status: true, engineer: { select: { name: true } } } },
          messages: { where: { template: { startsWith: 'client.' } }, orderBy: { createdAt: 'asc' }, select: { channel: true, recipient: true, subject: true, body: true, status: true, createdAt: true, sentAt: true } },
          inspection: { select: { report: { select: { number: true, versions: { orderBy: { version: 'asc' }, select: { version: true, createdAt: true, snapshot: true } } } } } },
        },
      },
    },
  })
  if (!c) throw notFound()
  const { requests, ...client } = c
  return {
    exportedAt: new Date().toISOString(),
    client,
    requests: requests.map(({ inspection, status, ...r }) => ({
      ...r, status: STATUS_LABEL[status],
      reports: inspection?.report?.versions.map((v) => ({ number: inspection.report!.number, version: v.version, approvedAt: v.createdAt, content: withoutKeys(v.snapshot) })) ?? [],
    })),
  }
}
const withoutKeys = (snapshot: unknown) => JSON.parse(JSON.stringify(snapshot, (k, v) => (k === 'storageKey' ? undefined : v))) as unknown
