import type { AnswerValue, Checklist, InspectionContext, Item, Package, Room } from './checklist/types'
import type { Status } from './workflow'

/** Wire format between the device and /api/inspections/[id]. Validation: src/server/inspections/schema.ts, so the device does not load zod. */
export type Annotation = { type: 'arrow' | 'circle'; x1: number; y1: number; x2: number; y2: number }

export type SyncOpBody =
  /** Rooms the device removed are listed, so rooms added elsewhere are never dropped by omission. */
  | { t: 'setup'; context: InspectionContext; rooms: Room[]; removedRoomIds: string[] }
  | { t: 'room.add'; room: Room }
  | { t: 'room.rename'; roomId: string; name: string }
  | { t: 'room.remove'; roomId: string }
  /**
   * Whole answer: value null = cleared. baseRev is the server revision the device saw; prevOpId is the device's
   * previous, possibly unconfirmed, write to the same answer. `resolves` marks the engineer's explicit choice in a conflict.
   */
  | { t: 'answer'; scope: string; questionKey: string; value: AnswerValue | null; note: string | null; baseRev: number; prevOpId: string | null; resolves?: boolean }
  /** The operation id is the finding id. */
  | { t: 'finding.create'; scope: string; questionKey: string | null; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] }
  | { t: 'photo.update'; photoId: string; caption?: string | null; annotations?: Annotation[] }
  | { t: 'photo.remove'; photoId: string }
export type SyncOp = SyncOpBody & { id: string; at: string }

export type StoredAnswer = { value: AnswerValue | null; note: string | null; rev: number; answeredAt: string }
export type SyncResult =
  | { id: string; status: 'applied'; rev?: number }
  | { id: string; status: 'conflict'; theirs: StoredAnswer }
  /** refused: will not succeed as is; the device keeps it and shows the message. retry: something it depends on has not arrived. */
  | { id: string; status: 'refused' | 'retry'; code: string; message: string }
export type SyncResponse = { status: Status; results: SyncResult[] }

export type PhotoMeta = { id: string; scope: string; questionKey: string | null; entryId: string | null; kind: 'photo' | 'plan'; caption: string | null; annotations: Annotation[] }
export type Bootstrap = {
  userId: string
  id: string
  requestNumber: string
  status: Status
  returnNote: string | null
  address: string
  packageLevel: Package
  checklist: Checklist
  context: InspectionContext
  setupConfirmed: boolean
  rooms: Room[]
  answers: ({ scope: string; questionKey: string } & StoredAnswer)[]
  photos: PhotoMeta[]
}

export const EDITABLE: readonly Status[] = ['in_progress', 'returned']
/** scheduled: opened ahead of the visit. Only the setup operation is accepted, and it starts the visit. */
export const ACCEPTS_SETUP: readonly Status[] = ['scheduled', ...EDITABLE]
export function lockedMessage(status: Status): string {
  const kept = 'Промените са запазени само на това устройство.'
  if (status === 'cancelled') return `Заявката е отказана. ${kept}`
  if (status === 'new' || status === 'calling' || status === 'no_answer') return `Часът на огледа е отменен и се уговаря нов. ${kept}`
  return `Огледът вече е предаден. ${kept}`
}
export const MAX_SYNC_BODY = 2_000_000
export const MAX_SYNC_OPS = 100
export const MAX_PHOTO_BYTES = 15_000_000

/** The question as asked in this scope of the pinned checklist, or null. roomKind null = 'general'. */
export function findQuestion(c: Checklist, roomKind: string | null, key: string): Item | null {
  const items = roomKind === null ? c.general.flatMap((s) => s.items) : (c.rooms[roomKind]?.blocks ?? []).flatMap((b) => c.blocks[b]?.items ?? [])
  const item = items.find((i) => i.key === key)
  return item && item.type !== 'auto' ? item : null
}
