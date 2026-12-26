import type { AnswerRecord, AnswerValue } from '@/domain/checklist/types'
import type { Bootstrap, StoredAnswer, SyncOp } from '@/domain/sync'
import type { Conflict } from './types'

/** Pure part of the store: what the engineer sees = last confirmed server state + operations still waiting. */
export type Base = Omit<Bootstrap, 'answers' | 'photos'>
export type KnownAnswer = { scope: string; questionKey: string; value: AnswerValue | null; note: string | null; rev: number }
export type AnswerOp = Extract<SyncOp, { t: 'answer' }>
export type OpenConflict = { scope: string; questionKey: string; mine: { value: AnswerValue | null; note: string | null }; theirs: StoredAnswer }

export const answerKey = (scope: string, questionKey: string) => `${scope}|${questionKey}`

export function applyToBase(base: Base, op: SyncOp): Base {
  switch (op.t) {
    case 'setup': {
      const gone = new Set([...op.removedRoomIds, ...op.rooms.map((r) => r.id)])
      return { ...base, context: op.context, setupConfirmed: true, rooms: sortRooms([...base.rooms.filter((r) => !gone.has(r.id)), ...op.rooms]) }
    }
    case 'room.add':
      return { ...base, rooms: sortRooms([...base.rooms.filter((r) => r.id !== op.room.id), op.room]) }
    case 'room.rename':
      return { ...base, rooms: base.rooms.map((r) => (r.id === op.roomId ? { ...r, name: op.name } : r)) }
    case 'room.remove':
      return { ...base, rooms: base.rooms.filter((r) => r.id !== op.roomId) }
    default:
      return base
  }
}
const sortRooms = (rooms: Base['rooms']) => rooms.sort((a, b) => a.sortOrder - b.sortOrder)

/** The engineer's own version always wins on screen; an open conflict is listed next to it. */
export function foldAnswers(known: KnownAnswer[], ops: SyncOp[], conflicts: OpenConflict[]): { answers: AnswerRecord[]; looseNotes: { scope: string; questionKey: string; note: string }[] } {
  const all = new Map<string, { scope: string; questionKey: string; value: AnswerValue | null; note: string | null }>()
  for (const k of known) all.set(answerKey(k.scope, k.questionKey), k)
  for (const c of conflicts) all.set(answerKey(c.scope, c.questionKey), { scope: c.scope, questionKey: c.questionKey, ...c.mine })
  for (const o of ops) if (o.t === 'answer') all.set(answerKey(o.scope, o.questionKey), o)
  const answers: AnswerRecord[] = []
  const looseNotes: { scope: string; questionKey: string; note: string }[] = []
  for (const { scope, questionKey, value, note } of all.values()) {
    if (value) answers.push({ scope, questionKey, value, note })
    else if (note) looseNotes.push({ scope, questionKey, note })
  }
  return { answers, looseNotes }
}
export const toConflict = (c: OpenConflict): Conflict => ({
  id: answerKey(c.scope, c.questionKey), scope: c.scope, questionKey: c.questionKey, mine: c.mine,
  theirs: { value: c.theirs.value, note: c.theirs.note, answeredAt: c.theirs.answeredAt },
})
/** Same content whatever the key order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x).filter((k) => x[k] !== undefined)
  return keys.length === Object.keys(y).filter((k) => y[k] !== undefined).length && keys.every((k) => sameValue(x[k], y[k]))
}
