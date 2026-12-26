import type { Checklist, Room } from './types'
import { isApproved } from './visibility'

/** Order in which rooms are created and listed. */
export const ROOM_ORDER = ['corridor', 'kitchen', 'living', 'kitchen_living', 'bedroom', 'bath_toilet', 'bathroom', 'toilet', 'terrace', 'storage']
const SHORT_NAME: Record<string, string> = {
  corridor: 'Коридор', kitchen: 'Кухня', living: 'Всекидневна', kitchen_living: 'Кухня с всекидневна', bedroom: 'Спалня',
  bathroom: 'Баня', toilet: 'Тоалетна', bath_toilet: 'Баня с тоалетна', terrace: 'Тераса', storage: 'Склад',
}
export const MAX_PER_KIND = 12

export type RoomSetup = {
  counts: Record<string, number>
  /** Kitchen and living room in one space. */
  kitchenLiving: boolean
  /** Bathroom and toilet in one space. */
  bathToilet: boolean
}

export const roomKindName = (checklist: Checklist, kind: string) => SHORT_NAME[kind] ?? checklist.rooms[kind]?.title ?? kind

export function roomKinds(checklist: Checklist): string[] {
  const rank = (k: string) => { const i = ROOM_ORDER.indexOf(k); return i < 0 ? ROOM_ORDER.length : i }
  return Object.keys(checklist.rooms).filter((k) => isApproved(checklist.rooms[k]!)).sort((a, b) => rank(a) - rank(b))
}

/** Kinds that can be counted with the chosen layout. Combined rooms replace the separate ones. */
export function activeKinds(checklist: Checklist, s: Pick<RoomSetup, 'kitchenLiving' | 'bathToilet'>): string[] {
  const off = new Set([...(s.kitchenLiving ? ['kitchen', 'living'] : ['kitchen_living']), s.bathToilet ? 'bathroom' : 'bath_toilet'])
  return roomKinds(checklist).filter((k) => !off.has(k))
}

/** Starting point; an existing room list wins. */
export function initialSetup(rooms: Room[]): RoomSetup {
  if (!rooms.length) return { kitchenLiving: false, bathToilet: true, counts: { corridor: 1, kitchen: 1, living: 1, kitchen_living: 1, bedroom: 1, bath_toilet: 1, bathroom: 1 } }
  const counts: Record<string, number> = {}
  for (const r of rooms) counts[r.kind] = (counts[r.kind] ?? 0) + 1
  return { counts, kitchenLiving: !!counts.kitchen_living, bathToilet: !counts.bathroom }
}

/** Creates exactly the counted rooms. Existing ones keep their id and own name, so nothing already filled is lost. */
export function generateRooms(checklist: Checklist, setup: RoomSetup, existing: Room[], newId: () => string): Room[] {
  const out: Room[] = []
  for (const kind of activeKinds(checklist, setup)) {
    const count = Math.max(0, Math.min(MAX_PER_KIND, setup.counts[kind] ?? 0))
    const kept = existing.filter((r) => r.kind === kind).sort((a, b) => a.sortOrder - b.sortOrder)
    const base = roomKindName(checklist, kind)
    const auto = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\d+)?$`)
    for (let i = 0; i < count; i++) {
      const old = kept[i]
      const name = old && !auto.test(old.name) ? old.name : count > 1 ? `${base} ${i + 1}` : base
      out.push({ id: old?.id ?? newId(), kind, name, sortOrder: out.length })
    }
  }
  return out
}

/** First free name for a room added during the visit: "Баня", then "Баня 2". */
export function nextRoomName(checklist: Checklist, kind: string, rooms: Room[]): string {
  const base = roomKindName(checklist, kind)
  const taken = new Set(rooms.map((r) => r.name))
  if (!rooms.some((r) => r.kind === kind) && !taken.has(base)) return base
  let n = rooms.filter((r) => r.kind === kind).length + 1
  while (taken.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}
