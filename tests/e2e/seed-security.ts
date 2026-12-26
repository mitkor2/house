import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import type { RoleName } from '@/generated/prisma/client'
import { hashToken, newToken, trackToken } from '@/server/crypto'
import { db } from '@/server/db'
import { boss } from '@/server/queue'
import { createReportLink } from '@/server/report/links'
import { renderReportPdf } from '@/server/report/pdf-job'
import { approveInspection } from '@/server/review'
import { createUser } from '../helpers/factory'
import { CANARY_STRINGS, seedReportInspection } from '../helpers/report-seed'

/** Run with tsx: two inspections full of canary values, a session per kind of person, printed as JSON. */
const OFFICE = 'КАНАРЧЕ-ОФИС'
const CLIENT = 'Клиент Измислен'
async function session(userId: string, mfaPassed = true) {
  const token = newToken()
  await db.session.create({ data: { userId, tokenHash: hashToken(token), mfaPassed, expiresAt: new Date(Date.now() + 3600_000) } })
  return token
}
async function person(roles: RoleName[], over: { mfa?: boolean; temporary?: boolean; enrolled?: boolean } = {}) {
  const u = await createUser(...roles)
  await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: over.enrolled === false ? null : new Date(), mustChangePassword: over.temporary ?? false } })
  return session(u.id, over.mfa ?? true)
}
async function inspection(sent: boolean) {
  const s = await seedReportInspection({ email: `${randomUUID()}@canary-client.invalid` })
  await db.request.update({ where: { id: s.request.id }, data: { internalNote: OFFICE } })
  let token = ''
  let share = ''
  if (sent) {
    // The same person holds every role, but did the visit: still refused.
    await approveInspection({ id: s.reviewer.id, roles: ['reviewer'] }, s.inspectionId)
    const v = await db.reportVersion.findFirstOrThrow({ where: { report: { inspectionId: s.inspectionId } }, select: { id: true, reportId: true } })
    await renderReportPdf(v.id)
    token = (await createReportLink(db, { reportId: v.reportId, kind: 'client' })).url.split('/r/')[1]!
    share = (await createReportLink(db, { reportId: v.reportId, kind: 'share' })).url.split('/r/')[1]!
  }
  const photo = await db.photo.findFirstOrThrow({ where: { inspectionId: s.inspectionId, kind: 'photo' }, select: { id: true } })
  const { partnerId, clientId } = await db.request.findUniqueOrThrow({ where: { id: s.request.id } })
  return { inspectionId: s.inspectionId, requestId: s.request.id, clientId, partnerId, photoId: photo.id, track: trackToken(s.request.id), token, share, owner: await session(s.engineer.id), reviewer: await session(s.reviewer.id), engineerId: s.engineer.id }
}
const [open, sent] = [await inspection(false), await inspection(true)]
const checklistId = (await db.checklistVersion.findFirstOrThrow({ orderBy: { version: 'desc' } })).id
const people = {
  admin: await person(['admin']), stranger: await person(['engineer']),
  noSecondFactor: await person(['admin', 'engineer', 'reviewer'], { mfa: false }), neverEnrolled: await person(['admin'], { enrolled: false }), temporary: await person(['admin', 'engineer', 'reviewer'], { temporary: true }),
}
console.log(`SEED${JSON.stringify({ open, sent, checklistId, people, secrets: [...CANARY_STRINGS.filter((x) => !['КАНАРЧЕ-ВЪТРЕШНО', 'ORIGINAL'].includes(x)), OFFICE, 'canary-client.invalid'], notes: ['КАНАРЧЕ-ВЪТРЕШНО', CLIENT, 'ORIGINAL', 'storageKey'] })}`)
await (await boss()).stop()
await db.$disconnect()
