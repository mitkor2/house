import { randomBytes, randomUUID } from 'node:crypto'
import type { Prisma, RequestStatus } from '@/generated/prisma/client'
import type { Package } from '@/domain/checklist/types'
import type { BuildReportInput } from '@/domain/report/build'
import { hashToken, trackToken } from '@/server/crypto'
import { db } from '@/server/db'
import { seedBase } from '@/server/seed/base'
import { storage } from '@/server/storage'
import { CANARY, exampleInput, examplePhotos, exampleReport, placeholder } from './report-example'

const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue
let n = 0
/** Stores the invented example as a real inspection waiting for approval, with canary values in every internal field. */
export async function seedReportInspection(o: { status?: RequestStatus; email?: string | null; level?: Package; engineerId?: string; startedAt?: Date } = {}) {
  await seedBase(db)
  // Device ids are primary keys, so every copy of the example gets its own.
  const prefix = randomUUID().slice(0, 24)
  const own = <T,>(x: T): T => JSON.parse(JSON.stringify(x).replaceAll('00000000-0000-4000-8000-', prefix)) as T
  const ex = own<BuildReportInput>(exampleReport({ input: exampleInput(o.level ?? 'detailed') }))
  const originals = examplePhotos.map((p) => p.id)
  await Promise.all(ex.photos.map(async (p, i) => {
    p.storageKey = `test/${p.id}-report.jpg`
    await storage().put(p.storageKey, await placeholder(originals[i]!), 'image/jpeg')
  }))
  const person = (name: string, role: 'engineer' | 'reviewer') =>
    db.user.create({ data: { email: `${randomUUID()}@test.invalid`, name, phone: CANARY.phone, passwordHash: 'x', feeCents: CANARY.feeCents, roles: { create: [{ role }] } } })
  const engineer = o.engineerId ? await db.user.findUniqueOrThrow({ where: { id: o.engineerId } }) : await person('Иво Примеров', 'engineer')
  const reviewer = await person('Рая Образцова', 'reviewer')
  const id = randomUUID()
  n += 1
  const pack = await db.package.findUniqueOrThrow({ where: { level: ex.input.packageLevel } })
  const version = await db.checklistVersion.findFirstOrThrow({ where: { publishedAt: { not: null } }, orderBy: { version: 'desc' } })
  const request = await db.request.create({
    data: {
      id, number: `HC-T${process.pid}-${String(n).padStart(4, '0')}-${randomBytes(2).toString('hex')}`, status: o.status ?? 'in_review', package: { connect: { id: pack.id } }, consentAt: new Date(), consentVersion: 'test', trackTokenHash: hashToken(trackToken(id)),
      netCents: 15_000, vatRateBp: 2000, grossCents: 18_000, engineerFeeCents: CANARY.feeCents, partnerDiscountCents: CANARY.partnerDiscountCents, internalNote: CANARY.internal, clientNote: CANARY.internal,
      client: { create: { name: 'Клиент Измислен', phone: `+35988${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, email: o.email === undefined ? CANARY.email : o.email } },
      partner: { create: { code: randomUUID(), name: CANARY.partner, contact: CANARY.phone, discountCents: CANARY.discountCents } },
      property: { create: { ...ex.property, type: 'apartment' as const, floor: 4, entranceBell: CANARY.internal, accessPerson: CANARY.internal, parkingNote: CANARY.internal } },
    },
  })
  const { input } = ex
  const inspection = await db.inspection.create({
    data: {
      requestId: request.id, engineerId: engineer.id, reviewerId: reviewer.id, checklistVersionId: version.id, packageLevel: input.packageLevel, context: json(input.context),
      setupConfirmedAt: new Date(), startedAt: o.startedAt ?? ex.inspectedAt, submittedAt: new Date(ex.issuedAt), summary: ex.summary, summaryConfirmedAt: new Date(), returnNote: CANARY.internal,
      planPhotoId: ex.planPhotoId, textOverrides: json(ex.textOverrides),
      rooms: { create: input.rooms },
      answers: { create: input.answers.map((a) => ({ scope: a.scope, questionKey: a.questionKey, value: json(a.value), note: CANARY.internal, lastOpId: randomUUID(), deviceId: 'test', answeredAt: new Date() })) },
      photos: { create: ex.photos.map((p) => ({ id: p.id, scope: p.scope, kind: p.id === ex.planPhotoId ? 'plan' : 'photo', originalKey: `test/${p.id}-ORIGINAL.jpg`, reportKey: p.storageKey, caption: p.caption, width: p.width, height: p.height, sizeBytes: 1, sha256: 'x', takenAt: new Date(ex.inspectedAt) })) },
    },
  })
  for (const { photoIds, ...f } of ex.findings)
    await db.finding.create({ data: { ...f, inspectionId: inspection.id, source: 'answer', suggestedSeverity: f.severity, severityReason: CANARY.internal, noPhotoReason: CANARY.internal, photos: { create: photoIds.map((photoId, sortOrder) => ({ photoId, sortOrder })) } } })
  return { request, inspectionId: inspection.id, engineer, reviewer, example: ex }
}
/** Every string that must never reach a client. */
export const CANARY_STRINGS = [String(CANARY.feeCents), String(CANARY.partnerDiscountCents), String(CANARY.discountCents), '777,71', '777.71', CANARY.internal, CANARY.partner, CANARY.phone, CANARY.phone.slice(4), CANARY.email, 'ORIGINAL']
export const leaks = (s: string) => CANARY_STRINGS.filter((c) => s.includes(c))
