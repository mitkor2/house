import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { InspectionContext, Room } from '@/domain/checklist/types'
import type { SyncOp, SyncOpBody } from '@/domain/sync'
import type { SessionUser } from '@/server/auth/session'
import { db } from '@/server/db'
import { shippedChecklist } from '@/server/seed/base'
import { createRequest, createUser } from './factory'

export const context: InspectionContext = { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: false, hasGas: false, hasPlan: false }
export const asSession = (u: { id: string; name: string; email: string }, ...roles: SessionUser['roles']): SessionUser => ({ id: u.id, name: u.name, email: u.email, roles })

let version: Promise<string> | undefined
const checklistVersion = () =>
  (version ??= shippedChecklist().then(async (c) => (await db.checklistVersion.create({ data: { label: 'Тест', content: JSON.parse(JSON.stringify(c)), publishedAt: new Date() } })).id))

/** A scheduled request with an engineer; startInspection() may follow. */
export async function scheduledRequest() {
  await checklistVersion()
  const engineer = await createUser('engineer')
  const request = await createRequest()
  await db.request.update({ where: { id: request.id }, data: { status: 'scheduled' } })
  const startsAt = new Date('2030-01-07T08:00:00Z')
  await db.appointment.create({ data: { requestId: request.id, engineerId: engineer.id, createdById: engineer.id, startsAt, endsAt: new Date(+startsAt + 3600_000), blockedUntil: new Date(+startsAt + 7200_000) } })
  return { request, engineer: asSession(engineer, 'engineer') }
}
export async function runningInspection() {
  const { request, engineer } = await scheduledRequest()
  await db.request.update({ where: { id: request.id }, data: { status: 'in_progress' } })
  const inspection = await db.inspection.create({ data: { requestId: request.id, engineerId: engineer.id, checklistVersionId: await checklistVersion(), packageLevel: 'detailed', context, startedAt: new Date() } })
  return { request, engineer, inspection }
}
export const op = <T extends SyncOpBody>(body: T, id: string = randomUUID()): SyncOp => ({ ...body, id, at: new Date().toISOString() })
export const room = (kind = 'bedroom', name = 'Спалня 1', sortOrder = 0): Room => ({ id: randomUUID(), kind, name, sortOrder })

/** JPEG from a phone: sideways sensor (EXIF orientation 6) and GPS coordinates. */
export function phonePhoto(seed = 0): Promise<Buffer> {
  return sharp({ create: { width: 320, height: 200, channels: 3, background: { r: (seed * 37) % 256, g: (seed * 91) % 256, b: 120 } } })
    .withExif({ IFD0: { Make: 'TestPhone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '42/1 41/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '23/1 19/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer()
}
