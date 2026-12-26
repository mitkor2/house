import { randomUUID } from 'node:crypto'
import type { AnswerValue, InspectionContext } from '@/domain/checklist/types'
import type { Role, Status } from '@/domain/workflow'
import type { RoleName } from '@/generated/prisma/client'
import { db } from '@/server/db'
import { seedBase } from '@/server/seed/base'
import { createRequest, createUser } from './factory'

export const context: InspectionContext = { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: true, hasGas: false, hasPlan: false }
export const no: AnswerValue = { t: 'check', v: 'no' }
export const yes: AnswerValue = { t: 'check', v: 'yes' }

export async function user(...roles: RoleName[]) {
  const u = await createUser(...roles)
  return { id: u.id, roles: roles as Role[] }
}
/** An inspection in the given state, with one room of each kind asked for. */
export async function createInspection(engineerId: string, over: { status?: Status; kinds?: string[]; context?: Partial<InspectionContext> } = {}) {
  await seedBase(db)
  const version = await db.checklistVersion.findFirstOrThrow({ where: { publishedAt: { not: null } }, orderBy: { version: 'desc' } })
  const request = await createRequest()
  const startsAt = new Date(Date.UTC(2031, 0, 1) + Math.floor(Math.random() * 1e6) * 6 * 3600_000)
  await db.appointment.create({ data: { requestId: request.id, engineerId, createdById: engineerId, startsAt, endsAt: new Date(+startsAt + 3600_000), blockedUntil: new Date(+startsAt + 7200_000) } })
  await db.request.update({ where: { id: request.id }, data: { status: over.status ?? 'in_progress', internalNote: 'ВЪТРЕШНА', engineerFeeCents: 7777 } })
  const inspection = await db.inspection.create({
    data: {
      requestId: request.id, engineerId, checklistVersionId: version.id, packageLevel: 'detailed', context: { ...context, ...over.context }, setupConfirmedAt: new Date(), startedAt: new Date(),
      rooms: { create: (over.kinds ?? ['bedroom', 'terrace']).map((kind, sortOrder) => ({ id: randomUUID(), kind, name: `${kind} ${sortOrder + 1}`, sortOrder })) },
    },
    include: { rooms: { orderBy: { sortOrder: 'asc' } } },
  })
  return { id: inspection.id, requestId: request.id, number: request.number, rooms: inspection.rooms }
}
export async function answer(inspectionId: string, scope: string, questionKey: string, value: AnswerValue, note?: string) {
  const data = { value, note: note ?? null, lastOpId: randomUUID(), deviceId: 'test', answeredAt: new Date() }
  await db.answer.upsert({ where: { inspectionId_scope_questionKey: { inspectionId, scope, questionKey } }, create: { inspectionId, scope, questionKey, ...data }, update: data })
}
export async function photo(inspectionId: string, scope: string, questionKey: string | null, over: { kind?: 'photo' | 'plan'; entryId?: string } = {}) {
  const id = randomUUID()
  await db.photo.create({ data: { id, inspectionId, scope, questionKey, originalKey: `t/${id}-o.jpg`, reportKey: `t/${id}.jpg`, width: 100, height: 80, sizeBytes: 1, sha256: id, takenAt: new Date(), ...over } })
  return id
}
export const recalc = async (inspectionId: string) => {
  const { recalculateFindings } = await import('@/server/findings')
  await db.$transaction((tx) => recalculateFindings(tx, inspectionId))
}
export const findings = (inspectionId: string) => db.finding.findMany({ where: { inspectionId }, orderBy: { dedupeKey: 'asc' }, include: { photos: { orderBy: { sortOrder: 'asc' } } } })
