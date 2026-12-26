import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { checkTransition, TRANSITION_ERROR_LABEL, type Role, type Status } from '@/domain/workflow'
import { audit } from '../audit'
import type { Tx } from '../db'
import { AppError, notFound } from '../errors'

export type Actor = { id: string; roles: Role[] } | null

/**
 * The only way to change requests.status. Locks the row, checks role and conditions, writes history.
 * `data` is applied in the same update.
 */
export async function transition(
  tx: Tx,
  args: { requestId: string; to: Status; actor: Actor; note?: string | null; data?: Omit<Prisma.RequestUncheckedUpdateInput, 'status'> },
) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM requests WHERE id = ${args.requestId}::uuid FOR UPDATE`
  if (!locked.length) throw notFound()
  const request = await tx.request.findUniqueOrThrow({
    where: { id: args.requestId },
    include: { inspection: { select: { engineerId: true, report: { select: { _count: { select: { versions: true } } } } } }, appointments: { where: { status: 'active' } } },
  })
  const error = checkTransition(request.status, args.to, {
    actor: args.actor,
    engineerId: request.inspection?.engineerId ?? request.appointments[0]?.engineerId ?? null,
    note: args.note,
    hasActiveAppointment: request.appointments.length > 0,
    hasApprovedVersion: !!request.inspection?.report?._count.versions,
  })
  if (error) throw new AppError(error === 'forbidden' || error === 'own_inspection' ? 403 : 409, TRANSITION_ERROR_LABEL[error], error)
  const updated = await tx.request.update({ where: { id: request.id }, data: { ...args.data, status: args.to } })
  await tx.requestEvent.create({
    data: { requestId: request.id, actorId: args.actor?.id ?? null, fromStatus: request.status, toStatus: args.to, note: args.note?.trim() || null },
  })
  await audit({ actorId: args.actor?.id ?? null, action: 'request.transition', entity: 'request', entityId: request.id, details: { from: request.status, to: args.to } }, tx)
  return updated
}
