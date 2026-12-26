import 'server-only'
import { z } from 'zod'
import { answerValueSchema, contextSchema } from '@/domain/checklist/schema'
import { MAX_SYNC_OPS, type SyncOp } from '@/domain/sync'

const uuid = z.uuid()
const scope = z.union([z.literal('general'), uuid])
const questionKey = z.string().regex(/^[a-z0-9_]{1,80}$/)
const roomName = z.string().trim().min(1).max(80)
const room = z.object({ id: uuid, kind: z.string().max(40), name: roomName, sortOrder: z.number().int().min(0).max(100_000) })
const unit = z.number().min(0).max(1)
export const annotationsSchema = z.array(z.object({ type: z.enum(['arrow', 'circle']), x1: unit, y1: unit, x2: unit, y2: unit })).max(50)
const caption = z.string().max(500).nullable()
const envelope = { id: uuid, at: z.iso.datetime() }

export const syncOpSchema: z.ZodType<SyncOp> = z.discriminatedUnion('t', [
  z.object({ ...envelope, t: z.literal('setup'), context: contextSchema, rooms: z.array(room).max(60), removedRoomIds: z.array(uuid).max(200) }),
  z.object({ ...envelope, t: z.literal('room.add'), room }),
  z.object({ ...envelope, t: z.literal('room.rename'), roomId: uuid, name: roomName }),
  z.object({ ...envelope, t: z.literal('room.remove'), roomId: uuid }),
  z.object({
    ...envelope, t: z.literal('answer'), scope, questionKey, value: answerValueSchema.nullable(), note: z.string().max(4000).nullable(),
    baseRev: z.number().int().min(0), prevOpId: uuid.nullable(), resolves: z.boolean().optional(),
  }),
  z.object({
    ...envelope, t: z.literal('finding.create'), scope, questionKey: questionKey.nullable(), title: z.string().trim().min(1).max(300),
    observed: z.string().max(4000), severity: z.enum(['red', 'yellow']), photoIds: z.array(uuid).max(50),
  }),
  z.object({ ...envelope, t: z.literal('photo.update'), photoId: uuid, caption: caption.optional(), annotations: annotationsSchema.optional() }),
  z.object({ ...envelope, t: z.literal('photo.remove'), photoId: uuid }),
])
/** Operations are checked one by one, so a bad one does not hold back the rest. */
export const syncRequestSchema = z.object({ deviceId: uuid, ops: z.array(z.looseObject({ id: uuid })).min(1).max(MAX_SYNC_OPS) })
export const photoMetaSchema = z.object({
  id: uuid, scope, questionKey: questionKey.nullable(), entryId: z.string().max(60).nullable(), kind: z.enum(['photo', 'plan']),
  caption, annotations: annotationsSchema, takenAt: z.iso.datetime(),
})
