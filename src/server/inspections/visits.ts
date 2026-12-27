import 'server-only'
import type { InspectionContext } from '@/domain/checklist/types'
import type { BuildStage, PackageLevel, PropertyType } from '@/generated/prisma/client'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError, notFound } from '../errors'

export const ownsInspection = async (userId: string, inspectionId: string) =>
  (await db.inspection.count({ where: { id: inspectionId, engineerId: userId } })) > 0

const property = { select: { type: true, city: true, district: true, address: true, floor: true, entranceBell: true, accessPerson: true, parkingNote: true } } as const
const request = {
  select: { id: true, number: true, status: true, client: { select: { name: true, phone: true } }, property, package: { select: { name: true } }, inspection: { select: { id: true, engineerId: true, returnNote: true, submittedAt: true } } },
} as const

const DONE = ['submitted', 'in_review', 'approved', 'sent', 'closed'] as const

/** Own visits only. No prices, no fee, no internal notes; client contact only while the visit is still ahead. */
export async function myVisits(userId: string) {
  const [open, done] = await Promise.all([
    db.appointment.findMany({
      where: { engineerId: userId, status: 'active', request: { status: { in: ['scheduled', 'in_progress', 'returned'] } } },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true, request },
    }),
    db.inspection.findMany({
      where: { engineerId: userId, request: { status: { in: [...DONE] } } },
      orderBy: { submittedAt: 'desc' }, take: 20,
      select: { id: true, submittedAt: true, request: { select: { number: true, status: true, property: { select: { city: true, district: true, address: true } } } } },
    }),
  ])
  return { open, done }
}
export type OpenVisit = Awaited<ReturnType<typeof myVisits>>['open'][number]

const DEFAULTS = {
  package: { select: { level: true } },
  property: { select: { type: true, stage: true, construction: true, floor: true, hasGas: true, hasPlan: true } },
} as const
type Defaults = { package: { level: PackageLevel } | null; property: { type: PropertyType | null; stage: BuildStage | null; construction: string | null; floor: number | null; hasGas: boolean | null; hasPlan: boolean | null } }
/** What the request says about the property; the engineer confirms it on site. Without a chosen package the main one applies. */
function defaultsFrom({ package: pack, property: p }: Defaults) {
  // Booking asks for it, so this is only a request that was never booked.
  if (!p.type) throw new AppError(409, 'Видът на имота не е посочен. Обадете се в офиса.')
  const context: InspectionContext = {
    propertyType: p.type, stage: p.stage ?? 'old', construction: (p.construction as InspectionContext['construction'] | null) ?? 'unknown',
    floor: p.floor, above20m: false, hasGas: p.hasGas ?? false, hasPlan: p.hasPlan ?? false,
  }
  return { packageLevel: pack?.level ?? 'detailed', context }
}
/** The admin changed the request after the engineer had opened the visit ahead (D29). Nothing confirmed on site is touched. */
export async function refreshUnstarted(tx: Tx, requestId: string) {
  const r = await tx.request.findUniqueOrThrow({ where: { id: requestId }, select: DEFAULTS })
  if (r.property.type) await tx.inspection.updateMany({ where: { requestId, setupConfirmedAt: null }, data: defaultsFrom(r) })
}

/**
 * Creates the inspection of a confirmed visit the first time its engineer opens it. Idempotent.
 * Status is not touched: opening it the evening before, to have it offline, is not a started visit.
 */
export async function openInspection(userId: string, requestId: string): Promise<string> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM requests WHERE id = ${requestId}::uuid FOR UPDATE`
    const r = await tx.request.findUnique({
      where: { id: requestId },
      select: {
        ...DEFAULTS, status: true, inspection: { select: { id: true, engineerId: true, setupConfirmedAt: true } },
        appointments: { where: { status: 'active' }, select: { engineerId: true } },
      },
    })
    const mine = r?.appointments.some((a) => a.engineerId === userId)
    if (r?.inspection) {
      if (r.inspection.engineerId === userId) return r.inspection.id
      // The visit was given to another engineer before any work was done.
      if (!mine || r.status !== 'scheduled' || r.inspection.setupConfirmedAt) throw notFound()
      await tx.inspection.update({ where: { id: r.inspection.id }, data: { engineerId: userId } })
      return r.inspection.id
    }
    if (!r || !mine || r.status !== 'scheduled') throw notFound()
    const version = await tx.checklistVersion.findFirst({ where: { publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' }, select: { id: true } })
    if (!version) throw new AppError(409, 'Няма публикуван въпросник. Обадете се в офиса.')
    const created = await tx.inspection.create({
      data: { requestId, engineerId: userId, checklistVersionId: version.id, ...defaultsFrom(r) },
      select: { id: true },
    })
    await audit({ actorId: userId, action: 'inspection.open', entity: 'inspection', entityId: created.id }, tx)
    return created.id
  })
}
