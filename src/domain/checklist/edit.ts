import { z } from 'zod'
import { forbiddenWord } from '../wording'
import { parseChecklist } from './schema'
import { numberUnit, type Checklist, type Item, type Section } from './types'

/** Edits of a draft questionnaire. Pure: every patch returns a new, validated checklist. */
export type ApprovalTarget = 'section' | 'room' | 'item' | 'field'
export type Approval = { kind: ApprovalTarget; key: string; field: string | null; title: string; where: string; note: string | null; approved: boolean }

type Located = { item: Item; where: string; group: string }
function* allItems(c: Checklist): Generator<Located> {
  for (const s of c.general) for (const item of s.items) yield { item, where: s.title, group: `section:${s.key}` }
  for (const [key, b] of Object.entries(c.blocks)) for (const item of b.items) yield { item, where: b.title, group: `block:${key}` }
}
const waits = (x: { proposed?: boolean; draft?: boolean }) => Boolean(x.proposed || x.draft)

/** Everything added outside the team's checklist, approved or not. */
export function approvals(c: Checklist): Approval[] {
  const out: Approval[] = []
  const push = (kind: ApprovalTarget, key: string, field: string | null, title: string, where: string, x: { note?: string; approved?: boolean }) =>
    out.push({ kind, key, field, title, where, note: x.note ?? null, approved: x.approved === true })
  for (const s of c.general) if (waits(s)) push('section', s.key, null, s.title, 'Раздел', s)
  for (const [key, r] of Object.entries(c.rooms)) if (waits(r)) push('room', key, null, r.title, 'Помещение', r)
  for (const { item, where } of allItems(c)) {
    if (waits(item)) push('item', item.key, null, item.label, where, item)
    for (const f of item.fields ?? []) if (waits(f)) push('field', item.key, f.key, f.label, `${where}, ${item.label}`, f)
  }
  return out
}

export type Group = { id: string; title: string; kind: 'section' | 'block'; items: Item[]; section: Section | null }
export function groups(c: Checklist): Group[] {
  return [
    ...c.general.map((s) => ({ id: `section:${s.key}`, title: s.title, kind: 'section' as const, items: s.items, section: s })),
    ...Object.entries(c.blocks).map(([k, b]) => ({ id: `block:${k}`, title: b.title, kind: 'block' as const, items: b.items, section: null })),
  ]
}

const key = z.string().max(80)
const level = z.enum(['', 'basic', 'detailed', 'full'])
const label = z.string().trim().min(2, 'Напишете текст.').max(300)
  .refine((s) => !forbiddenWord(s), 'Текстът съдържа дума, която не се използва: „сертифициран“, „гарантираме“ или „патентован“.')
export const NEW_ITEM_TYPES = ['check', 'text', 'choice', 'yesno', 'photos'] as const
export const patchSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('approve'), kind: z.enum(['section', 'room', 'item', 'field']), key, field: key.nullish(), approved: z.boolean() }),
  z.object({
    op: z.literal('item'), key, label, enabled: z.boolean(), minPackage: level, onNo: z.enum(['', 'finding', 'info']), severity: z.enum(['', 'red', 'yellow']),
    options: z.array(z.string().trim().min(1).max(100)).max(30),
  }),
  z.object({ op: z.literal('section'), key, title: label, enabled: z.boolean(), minPackage: level }),
  z.object({ op: z.literal('add'), group: key, label, type: z.enum(NEW_ITEM_TYPES), minPackage: level, options: z.array(z.string().trim().min(1).max(100)).max(30) }),
  z.object({
    op: z.literal('rule'), key, text: label, norm: z.string().trim().max(200), confirmed: z.boolean(),
    params: z.record(z.string().max(60), z.number('Напишете число.').positive('Числото трябва да е над нула.').max(1_000_000)),
  }),
])
export type Patch = z.infer<typeof patchSchema>

/** A message for the person editing, in Bulgarian. */
export class EditError extends Error {}

/** undefined removes the property, so untouched questions stay byte-identical to the source. */
function assign<T extends object>(target: T, values: Partial<T>): string[] {
  const changed: string[] = []
  for (const [k, v] of Object.entries(values) as [keyof T & string, T[keyof T & string]][]) {
    if (JSON.stringify(target[k]) === JSON.stringify(v)) continue
    if (v === undefined) delete target[k]
    else target[k] = v
    changed.push(k)
  }
  return changed
}
/** Answers other questions depend on, e.g. „ТЕЦ“ in the heating question. */
function neededOptions(c: Checklist, itemKey: string): string[] {
  const conditions = [...c.general.map((s) => s.showIf), ...[...allItems(c)].map((x) => x.item.showIf)]
  return conditions.flatMap((s) => {
    const v = s?.[`answer:${itemKey}`]
    return Array.isArray(v) ? v : typeof v === 'string' && !/^[<>]/.test(v) ? [v] : []
  })
}

export function applyPatch(source: Checklist, patch: Patch): { checklist: Checklist; changed: string[]; target: string } {
  const c = structuredClone(source)
  const findItem = (k: string) => {
    const hit = [...allItems(c)].find((x) => x.item.key === k)
    if (!hit) throw new EditError('Въпросът не е намерен. Опреснете страницата.')
    return hit.item
  }
  const findSection = (k: string) => {
    const s = c.general.find((x) => x.key === k)
    if (!s) throw new EditError('Разделът не е намерен. Опреснете страницата.')
    return s
  }
  let changed: string[]
  let target: string
  switch (patch.op) {
    case 'approve': {
      const x = patch.kind === 'section' ? findSection(patch.key)
        : patch.kind === 'room' ? c.rooms[patch.key]
          : patch.kind === 'item' ? findItem(patch.key) : findItem(patch.key).fields?.find((f) => f.key === patch.field)
      if (!x || !waits(x)) throw new EditError('Това не чака одобрение. Опреснете страницата.')
      changed = assign(x as Item, { approved: patch.approved })
      target = patch.field ? `${patch.key}.${patch.field}` : patch.key
      break
    }
    case 'item': {
      const item = findItem(patch.key)
      const measured = ['number', 'dimensions', 'dimensions2'].includes(item.type)
      // The unit is read from the label; losing it would silently change what the engineer's number means.
      if (measured && numberUnit(item) !== numberUnit({ label: patch.label })) throw new EditError('Запазете мерната единица в скоби, например „(см)“.')
      if (item.options) {
        if (new Set(patch.options).size < 2) throw new EditError('Нужни са поне два различни отговора.')
        const lost = neededOptions(c, item.key).filter((o) => item.options!.includes(o) && !patch.options.includes(o))
        if (lost.length) throw new EditError(`Други въпроси зависят от отговора „${lost[0]}“. Не може да се махне или преименува.`)
      }
      changed = assign(item, {
        label: patch.label,
        enabled: patch.enabled ? (item.enabled === undefined ? undefined : true) : false,
        minPackage: patch.minPackage || undefined,
        ...(item.type === 'check' ? { onNo: patch.onNo || undefined, severity: patch.severity || undefined } : {}),
        ...(item.options ? { options: patch.options } : {}),
      })
      target = item.key
      break
    }
    case 'section': {
      const s = findSection(patch.key)
      changed = assign(s, { title: patch.title, enabled: patch.enabled ? (s.enabled === undefined ? undefined : true) : false, minPackage: patch.minPackage || undefined })
      target = s.key
      break
    }
    case 'add': {
      const g = groups(c).find((x) => x.id === patch.group)
      if (!g) throw new EditError('Разделът не е намерен. Опреснете страницата.')
      if (patch.type === 'choice' && new Set(patch.options).size < 2) throw new EditError('Напишете поне два различни отговора, всеки на нов ред.')
      const used = new Set([...allItems(c)].map((x) => x.item.key))
      let n = 1
      while (used.has(`custom_${n}`)) n++
      target = `custom_${n}`
      g.items.push({
        key: target, label: patch.label, type: patch.type,
        ...(patch.type === 'check' ? { onNo: 'finding', severity: 'yellow' } : {}),
        ...(patch.type === 'choice' ? { options: patch.options } : {}),
        ...(patch.minPackage ? { minPackage: patch.minPackage } : {}),
      })
      changed = ['added']
      break
    }
    case 'rule': {
      const r = c.rules.find((x) => x.key === patch.key)
      if (!r) throw new EditError('Правилото не е намерено. Опреснете страницата.')
      if (Object.keys(patch.params).sort().join() !== Object.keys(r.params ?? {}).sort().join()) throw new EditError('Попълнете всички числа на правилото.')
      for (const [k, v] of Object.entries(patch.params)) if (/Mm/.test(k) && !Number.isInteger(v)) throw new EditError('Милиметрите са цели числа.')
      changed = assign(r, { text: patch.text, norm: patch.norm || undefined, confirmed: patch.confirmed, ...(r.params ? { params: { ...r.params, ...patch.params } } : {}) })
      target = r.key
    }
  }
  parseChecklist(c)
  return { checklist: c, changed, target }
}

export type Difference = { title: string; where: string; what: string[] }
const FIELD_LABEL: Record<string, string> = {
  label: 'текст', title: 'заглавие', enabled: 'включен', minPackage: 'пакет', onNo: 'при „Не“', severity: 'ниво', options: 'отговори', approved: 'одобрение',
  text: 'текст', norm: 'норма', confirmed: 'потвърждение', params: 'числа',
}
/** What publishing `to` changes compared with `from`. */
export function diffChecklists(from: Checklist, to: Checklist): Difference[] {
  const flat = (c: Checklist) => {
    const m = new Map<string, { title: string; where: string; data: Record<string, unknown> }>()
    for (const s of c.general) m.set(`s:${s.key}`, { title: s.title, where: 'Раздел', data: { ...s, items: undefined } })
    for (const [k, r] of Object.entries(c.rooms)) m.set(`r:${k}`, { title: r.title, where: 'Помещение', data: r })
    for (const { item, where } of allItems(c)) {
      m.set(`i:${item.key}`, { title: item.label, where, data: { ...item, fields: undefined } })
      for (const f of item.fields ?? []) m.set(`f:${item.key}.${f.key}`, { title: f.label, where: item.label, data: f })
    }
    for (const r of c.rules) m.set(`n:${r.key}`, { title: r.text, where: 'Правило', data: r })
    return m
  }
  // jsonb does not keep key order, so objects are compared by sorted content.
  const canon = (v: unknown): string => (v && typeof v === 'object' && !Array.isArray(v) ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${canon(x)}`).join()}}` : (JSON.stringify(v) ?? ''))
  const a = flat(from)
  const b = flat(to)
  const out: Difference[] = []
  for (const [k, x] of b) {
    const old = a.get(k)
    if (!old) { out.push({ title: x.title, where: x.where, what: ['нов'] }); continue }
    const what = [...new Set([...Object.keys(old.data), ...Object.keys(x.data)])].filter((f) => canon(old.data[f]) !== canon(x.data[f])).map((f) => FIELD_LABEL[f] ?? f)
    if (what.length) out.push({ title: x.title, where: x.where, what })
  }
  for (const [k, x] of a) if (!b.has(k)) out.push({ title: x.title, where: x.where, what: ['махнат'] })
  return out
}
