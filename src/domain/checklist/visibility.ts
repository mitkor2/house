import type { AnswerRecord, AnswerValue, Checklist, InspectionContext, Item, Package, Room, Section, ShowIf } from './types'

export type InspectionInput = {
  checklist: Checklist
  context: InspectionContext
  packageLevel: Package
  rooms: Room[]
  answers: AnswerRecord[]
}
export type VisibleGroup = { key: string; title: string; items: Item[] }
export type VisibleScope = {
  scope: string
  title: string
  room: Room | null
  groups: VisibleGroup[]
}

const LEVEL: Record<Package, number> = { basic: 0, detailed: 1, full: 2 }
/** proposed/draft content is unusable until an admin approves it. */
export const isApproved = (x: { proposed?: boolean; draft?: boolean; approved?: boolean; enabled?: boolean }) =>
  x.enabled !== false && (!(x.proposed || x.draft) || x.approved === true)

export const inPackage = (min: Package | undefined, level: Package) => !min || LEVEL[level] >= LEVEL[min]

export class AnswerIndex {
  private map = new Map<string, AnswerRecord>()
  constructor(answers: AnswerRecord[]) {
    for (const a of answers) this.map.set(`${a.scope}|${a.questionKey}`, a)
  }
  get(scope: string, key: string) {
    return this.map.get(`${scope}|${key}`)
  }
}

function comparable(v: AnswerValue | undefined): string[] | number | null {
  switch (v?.t) {
    case 'check': case 'choice': return [v.v]
    case 'multi': return v.v
    case 'yesno': return [v.v ? 'yes' : 'no']
    case 'count': case 'number': return v.fact
    default: return null
  }
}

function matches(expected: string | boolean | string[], actual: string[] | number | boolean | null): boolean {
  if (actual === null) return false
  if (typeof expected === 'boolean') return actual === expected
  if (typeof expected === 'string') {
    const cmp = /^([<>])(-?\d+)$/.exec(expected)
    if (cmp) return typeof actual === 'number' && (cmp[1] === '>' ? actual > Number(cmp[2]) : actual < Number(cmp[2]))
    return Array.isArray(actual) && actual.includes(expected)
  }
  return Array.isArray(actual) && expected.some((e) => actual.includes(e))
}

/** Unknown or unanswered dependencies hide the question. All conditions must hold. */
export function showIfHolds(
  showIf: ShowIf | undefined,
  input: Pick<InspectionInput, 'context' | 'rooms'>,
  answer: (key: string) => AnswerValue | undefined,
  field: (key: string) => AnswerValue | undefined = () => undefined,
): boolean {
  if (!showIf) return true
  const { context: c, rooms } = input
  return Object.entries(showIf).every(([key, expected]) => {
    if (key.startsWith('answer:')) return matches(expected, comparable(answer(key.slice(7))))
    if (key.startsWith('field:')) return matches(expected, comparable(field(key.slice(6))))
    const facts: Record<string, string[] | number | boolean | null> = {
      stage: [c.stage],
      'property.type': [c.propertyType],
      'property.floor': c.floor,
      'property.hasGas': c.hasGas,
      'property.hasTerrace': rooms.some((r) => r.kind === 'terrace'),
    }
    return matches(expected, facts[key] ?? null)
  })
}

/** Repeater fields visible for one entry. */
export function visibleFields(item: Item, fields: Record<string, AnswerValue>, input: Pick<InspectionInput, 'context' | 'rooms'>): Item[] {
  return (item.fields ?? []).filter((f) => isApproved(f) && showIfHolds(f.showIf, input, () => undefined, (k) => fields[k]))
}

/** Everything that is asked in this inspection, in order. Hidden answers are kept but never appear here. */
export function visibleScopes(input: InspectionInput): VisibleScope[] {
  const { checklist, packageLevel, rooms } = input
  const index = new AnswerIndex(input.answers)

  const filterItems = (items: Item[], scope: string, kind: string | null): Item[] => {
    const byKey = new Map(items.map((i) => [i.key, i]))
    const shown = new Map<string, boolean>()
    const visible = (item: Item): boolean => {
      const cached = shown.get(item.key)
      if (cached !== undefined) return cached
      shown.set(item.key, false) // cycle guard
      const ok =
        item.type !== 'auto' && isApproved(item) && !item.onlyFor && inPackage(item.minPackage, packageLevel) &&
        (!item.askIn || (kind !== null && item.askIn.includes(kind))) &&
        showIfHolds(item.showIf, input, (key) => {
          // An answer hidden by its own condition must not keep its dependants alive.
          const dep = byKey.get(key)
          if (dep && !visible(dep)) return undefined
          return (index.get(scope, key) ?? index.get('general', key))?.value
        })
      shown.set(item.key, ok)
      return ok
    }
    return items.filter(visible)
  }
  const sectionVisible = (s: Section) =>
    isApproved(s) && inPackage(s.minPackage, packageLevel) && showIfHolds(s.showIf, input, (k) => index.get('general', k)?.value)

  const general: VisibleScope = {
    scope: 'general',
    title: 'Общо за имота',
    room: null,
    groups: checklist.general
      .filter(sectionVisible)
      .map((s) => ({ key: s.key, title: s.title, items: filterItems(s.items, 'general', null) }))
      .filter((g) => g.items.length > 0),
  }
  const perRoom = [...rooms]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((room): VisibleScope[] => {
      const type = checklist.rooms[room.kind]
      if (!type || !isApproved(type)) return []
      const items = type.blocks.flatMap((k) => checklist.blocks[k]?.items ?? [])
      const visible = new Set(filterItems(items, room.id, room.kind))
      return [{
        scope: room.id,
        title: room.name,
        room,
        groups: type.blocks
          .map((k) => ({ key: k, title: checklist.blocks[k]?.title ?? k, items: (checklist.blocks[k]?.items ?? []).filter((i) => visible.has(i)) }))
          .filter((g) => g.items.length > 0),
      }]
    })
  return [general, ...perRoom]
}
