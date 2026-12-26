import 'server-only'
import { isDeepStrictEqual } from 'node:util'
import type { AnswerValue, Checklist, Room } from '@/domain/checklist/types'
import { isApproved } from '@/domain/checklist/visibility'
import type { StoredAnswer, SyncOp, SyncResponse, SyncResult } from '@/domain/sync'
import type { Status } from '@/domain/workflow'
import { Prisma } from '@/generated/prisma/client'
import { audit } from '../audit'
import type { SessionUser } from '../auth/session'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { createManualFinding } from '../findings'
import { log } from '../log'
import { transition } from '../workflow/transition'
import { assertEditable, assertTarget, holds, later, lockStatus, refuse, requireOwnInspection } from './access'
import { projectMeasurements } from './measurements'
import { removePhoto, renderAnnotated, savePhotoEdit } from './photos'
import { syncOpSchema, syncRequestSchema } from './schema'

type Ctx = { inspectionId: string; checklist: Checklist; user: SessionUser; deviceId: string }
type Outcome = { status: 'applied'; rev?: number } | { status: 'conflict'; theirs: StoredAnswer }

/** Applies device operations in order. Replayed ids return their stored result; failures never stop the rest. */
export async function syncInspection(inspectionId: string, user: SessionUser, body: unknown): Promise<SyncResponse> {
  const { requestId } = await requireOwnInspection(inspectionId, user)
  const { deviceId, ops } = syncRequestSchema.parse(body)
  const { checklistVersion } = await db.inspection.findUniqueOrThrow({ where: { id: inspectionId }, select: { checklistVersion: { select: { content: true } } } })
  const ctx: Ctx = { inspectionId, user, deviceId, checklist: checklistVersion.content as unknown as Checklist }
  const results: SyncResult[] = []
  let status: Status | undefined
  for (const raw of ops) {
    const parsed = syncOpSchema.safeParse(raw)
    if (!parsed.success) {
      results.push({ id: raw.id, status: 'refused', code: 'invalid', message: 'Записът не е приет: непознат или грешен формат.' })
      continue
    }
    const op = parsed.data
    try {
      const done = await applyOnce(ctx, requestId, op)
      status = done.status
      results.push(done.result)
    } catch (e) {
      if (e instanceof AppError) results.push({ id: op.id, status: e.code === 'retry' ? 'retry' : 'refused', code: e.code, message: e.message })
      else {
        log.error({ err: e, inspectionId, opId: op.id, op: op.t }, 'sync operation failed')
        results.push({ id: op.id, status: 'retry', code: 'unexpected', message: 'Сървърът не успя да запише промяната. Ще опитаме отново.' })
      }
    }
  }
  status ??= (await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { status: true } })).status
  return { status, results }
}

async function applyOnce(ctx: Ctx, requestId: string, op: SyncOp): Promise<{ status: Status; result: SyncResult }> {
  // Drawing is slow and must not hold the row lock.
  const annotatedKey = op.t === 'photo.update' && op.annotations && !(await db.syncOp.count({ where: { id: op.id } }))
    ? await renderAnnotated(ctx.inspectionId, op.photoId, op.annotations) : undefined
  return db.$transaction(async (tx) => {
    const status = await lockStatus(tx, requestId)
    const seen = await tx.syncOp.findUnique({ where: { id: op.id } })
    if (seen) {
      if (seen.inspectionId !== ctx.inspectionId) throw refuse('Записът не е приет.')
      return { status, result: seen.result as unknown as SyncResult }
    }
    // Ownership may have changed since the request began.
    if (!(await holds(tx, ctx.inspectionId, ctx.user.id))) throw new AppError(404, 'Огледът вече не е при Вас.', 'not_found')
    assertEditable(status, op.t === 'setup')
    if (op.t === 'setup') await startVisit(tx, ctx, requestId, status, op.at)
    const result: SyncResult = { id: op.id, ...(await apply(tx, ctx, op, annotatedKey)) }
    await tx.syncOp.create({ data: { id: op.id, inspectionId: ctx.inspectionId, result: result as unknown as Prisma.InputJsonObject } })
    return { status: status === 'scheduled' ? 'in_progress' : status, result }
  }, { timeout: 15_000, maxWait: 10_000 })
}

async function apply(tx: Tx, ctx: Ctx, op: SyncOp, annotatedKey?: string | null): Promise<Outcome> {
  const { inspectionId } = ctx
  switch (op.t) {
    case 'setup': {
      await saveRooms(tx, ctx, op.rooms)
      await tx.inspectionRoom.updateMany({
        where: { inspectionId, deletedAt: null, id: { in: op.removedRoomIds.filter((id) => !op.rooms.some((r) => r.id === id)) } },
        data: { deletedAt: new Date(), rev: { increment: 1 } },
      })
      await tx.inspection.update({ where: { id: inspectionId }, data: { context: op.context } })
      return { status: 'applied' }
    }
    case 'room.add':
      await saveRooms(tx, ctx, [op.room])
      return { status: 'applied' }
    case 'room.rename':
    case 'room.remove': {
      const { count } = await tx.inspectionRoom.updateMany({
        where: { id: op.roomId, inspectionId },
        data: op.t === 'room.rename' ? { name: op.name, rev: { increment: 1 } } : { deletedAt: new Date(), rev: { increment: 1 } },
      })
      if (!count) throw later('Помещението още не е изпратено.')
      return { status: 'applied' }
    }
    case 'answer':
      return applyAnswer(tx, ctx, op)
    case 'finding.create': {
      await assertTarget(tx, ctx.checklist, inspectionId, op.scope, op.questionKey)
      const photoIds = [...new Set(op.photoIds)]
      const present = await tx.photo.findMany({ where: { id: { in: photoIds }, inspectionId }, select: { id: true, deletedAt: true } })
      if (present.length !== photoIds.length) throw later('Снимките към констатацията още се качват.')
      const live = new Set(present.filter((p) => !p.deletedAt).map((p) => p.id))
      await createManualFinding(tx, {
        id: op.id, inspectionId, scope: op.scope, questionKey: op.questionKey, title: op.title, observed: op.observed, severity: op.severity,
        photoIds: photoIds.filter((id) => live.has(id)),
      })
      return { status: 'applied' }
    }
    case 'photo.update':
      if (!(await savePhotoEdit(tx, inspectionId, op.photoId, { caption: op.caption, annotations: op.annotations, annotatedKey }))) throw later('Снимката още не е качена.')
      return { status: 'applied' }
    case 'photo.remove':
      if (await removePhoto(tx, inspectionId, op.photoId))
        await audit({ actorId: ctx.user.id, action: 'photo.remove', entity: 'photo', entityId: op.photoId, details: { inspectionId } }, tx)
      return { status: 'applied' }
  }
}

/** The first confirmed setup is the start of the visit, at the time it happened on site, even if it is sent hours later. */
async function startVisit(tx: Tx, ctx: Ctx, requestId: string, status: Status, happenedAt: string) {
  if (status === 'scheduled') await transition(tx, { requestId, to: 'in_progress', actor: ctx.user })
  const i = await tx.inspection.findUniqueOrThrow({ where: { id: ctx.inspectionId }, select: { startedAt: true, setupConfirmedAt: true, createdAt: true } })
  const at = new Date(Math.max(i.createdAt.getTime(), Math.min(Date.parse(happenedAt), Date.now())))
  await tx.inspection.update({ where: { id: ctx.inspectionId }, data: { startedAt: i.startedAt ?? at, setupConfirmedAt: i.setupConfirmedAt ?? at } })
}

async function saveRooms(tx: Tx, ctx: Ctx, rooms: Room[]) {
  const existing = await tx.inspectionRoom.findMany({ where: { id: { in: rooms.map((r) => r.id) } }, select: { id: true, inspectionId: true, kind: true } })
  const known = new Map(existing.map((r) => [r.id, r]))
  for (const room of rooms) {
    const type = ctx.checklist.rooms[room.kind]
    if (!type || !isApproved(type)) throw refuse('Този вид помещение не е в чек-листа.')
    const old = known.get(room.id)
    if (!old) await tx.inspectionRoom.create({ data: { ...room, inspectionId: ctx.inspectionId } })
    else if (old.inspectionId !== ctx.inspectionId || old.kind !== room.kind) throw refuse('Помещението не е прието.')
    else await tx.inspectionRoom.update({ where: { id: room.id }, data: { name: room.name, sortOrder: room.sortOrder, deletedAt: null, rev: { increment: 1 } } })
  }
}

async function applyAnswer(tx: Tx, ctx: Ctx, op: Extract<SyncOp, { t: 'answer' }>): Promise<Outcome> {
  const { inspectionId } = ctx
  const { scope, questionKey, note } = op
  await assertTarget(tx, ctx.checklist, inspectionId, scope, questionKey)
  const where = { inspectionId_scope_questionKey: { inspectionId, scope, questionKey } }
  const row = await tx.answer.findUnique({ where })
  const now = new Date()
  // Device clocks drift: never accept a time in the future.
  const at = new Date(Math.min(Date.parse(op.at), now.getTime()))
  const value = op.value === null ? Prisma.JsonNull : (op.value as unknown as Prisma.InputJsonObject)
  const written = { value, note, lastOpId: op.id, deviceId: ctx.deviceId, answeredAt: at }

  if (!row) {
    await tx.answer.create({ data: { inspectionId, scope, questionKey, ...written } })
    await projectMeasurements(tx, inspectionId, scope, questionKey, op.value)
    return { status: 'applied', rev: 1 }
  }
  const stored = row.value as AnswerValue | null
  if (isDeepStrictEqual(stored, op.value) && row.note === note) {
    // Same content: nothing to overwrite. Remembering the id keeps this device's next write in its chain.
    await tx.answer.update({ where, data: { lastOpId: op.id } })
    return { status: 'applied', rev: row.rev }
  }
  if (op.baseRev !== row.rev && op.prevOpId !== row.lastOpId)
    return { status: 'conflict', theirs: { value: stored, note: row.note, rev: row.rev, answeredAt: row.answeredAt.toISOString() } }

  await tx.answer.update({ where, data: { ...written, rev: row.rev + 1 } })
  await projectMeasurements(tx, inspectionId, scope, questionKey, op.value)
  return { status: 'applied', rev: row.rev + 1 }
}
