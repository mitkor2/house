import type { AnswerRecord, AnswerValue, Checklist, InspectionContext, Package, Room } from '@/domain/checklist/types'
import type { Status } from '@/domain/workflow'

/** Contract between the engineer screens and the offline store (src/client/inspection/store.ts). */
export type SaveState =
  | { kind: 'saved' }
  /** Stored on the device, waiting for a connection. */
  | { kind: 'waiting'; count: number }
  | { kind: 'error'; count: number; message: string }

export type LocalPhoto = {
  id: string
  scope: string
  questionKey: string | null
  entryId: string | null
  kind: 'photo' | 'plan'
  caption: string | null
  annotations: Annotation[]
  /** object: URL while on the device, signed URL once uploaded and not cached */
  url: string
  uploaded: boolean
}
export type Annotation = { type: 'arrow' | 'circle'; x1: number; y1: number; x2: number; y2: number }

/** Another device changed the same answer. Never overwritten silently. */
export type Conflict = {
  id: string
  scope: string
  questionKey: string
  mine: { value: AnswerValue | null; note: string | null }
  theirs: { value: AnswerValue | null; note: string | null; answeredAt: string }
}
export type InspectionState = {
  id: string
  requestNumber: string
  status: Status
  returnNote: string | null
  address: string
  checklist: Checklist
  packageLevel: Package
  context: InspectionContext
  setupConfirmed: boolean
  rooms: Room[]
  answers: AnswerRecord[]
  /** Notes on questions that have no answer yet (an AnswerRecord always has a value). */
  looseNotes: { scope: string; questionKey: string; note: string }[]
  photos: LocalPhoto[]
  conflicts: Conflict[]
  save: SaveState
  online: boolean
}
export interface InspectionActions {
  confirmSetup(context: InspectionContext, rooms: Room[]): Promise<void>
  addRoom(kind: string, name: string): Promise<Room>
  renameRoom(roomId: string, name: string): Promise<void>
  /** Soft delete; the UI asks first when the room has answers or photos. */
  removeRoom(roomId: string): Promise<void>
  /** value null clears the answer. Resolves once the write is durable in IndexedDB. */
  setAnswer(scope: string, questionKey: string, value: AnswerValue | null): Promise<void>
  setNote(scope: string, questionKey: string, note: string): Promise<void>
  /** Resizes to ~2000 px on the device, stores, queues. */
  addPhotos(files: File[], target: { scope: string; questionKey?: string; entryId?: string; kind?: 'photo' | 'plan' }): Promise<LocalPhoto[]>
  updatePhoto(id: string, patch: { caption?: string | null; annotations?: Annotation[] }): Promise<void>
  removePhoto(id: string): Promise<void>
  /** Turns an internal note or an own observation into a finding draft. Works offline. */
  createManualFinding(f: { scope: string; questionKey?: string; title: string; observed: string; severity: 'red' | 'yellow'; photoIds: string[] }): Promise<void>
  resolveConflict(id: string, keep: 'mine' | 'theirs'): Promise<void>
  retrySync(): Promise<void>
}
/** `state` is null while loading; `error` when the inspection was never opened on this device and there is no connection. */
export type UseInspection = (id: string) => { state: InspectionState | null; actions: InspectionActions; error: string | null }
