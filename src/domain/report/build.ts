import { AnswerIndex, isApproved, visibleFields, visibleScopes, type InspectionInput, type VisibleScope } from '../checklist/visibility'
import { hasNoDoor } from '../checklist/completeness'
import { numberUnit, type AnswerValue, type Checklist, type Dims, type Item, type Severity } from '../checklist/types'
import { NOT_A_CERTIFICATE, NOT_CHECKED_LABEL } from '../labels'
import { formatArea, formatCentimetres, formatMetres } from '../units'
import type { ReportFinding, ReportPhoto, ReportRoom, ReportSnapshot } from './types'

/** Rows of the findings table, reduced to what a client may see. */
export type FindingInput = {
  dedupeKey: string
  scope: string
  questionKey: string | null
  ruleKey: string | null
  entryId: string | null
  title: string
  observed: string
  measurement: string | null
  recommendation: string | null
  specialist: string | null
  due: ReportFinding['due']
  severity: Severity
  sortOrder: number
  /** False = the answer changed or a person dismissed it. */
  active: boolean
  planX: number | null
  planY: number | null
  photoIds: string[]
}
/** storageKey must point to the EXIF-free or annotated copy, never to the original. */
export type PhotoInput = ReportPhoto & { scope: string; questionKey: string | null; entryId: string | null }
export type BuildReportInput = {
  number: string
  version: number
  versionReason: string | null
  issuedAt: Date
  inspectedAt: Date
  input: InspectionInput
  packageName: string
  property: Pick<ReportSnapshot['property'], 'areaDm2' | 'city' | 'district' | 'address'>
  engineerName: string
  reviewerName: string
  company: ReportSnapshot['company']
  summary: string | null
  scopeText: string
  textOverrides: Record<string, string>
  planPhotoId: string | null
  findings: FindingInput[]
  photos: PhotoInput[]
}

export const GENERAL = 'Общо за имота'
export const UNMARKED = 'Не е отбелязано'
const GOOD_CONDITION = ['Добро', 'Много добро']
const BAD_CONDITION = 'Компрометирано'
/** Blocks and lists that are filled in only when there is something to write. */
const OPTIONAL_BLOCKS = ['measure', 'inventory', 'notes']
const SURFACE_BLOCK = 'condition'
const OUTLET_BLOCKS = ['electric', 'tv_net', 'heating_room']
/** Plain names for questions that wait for approval; their labels are worded as a good answer. */
const PLAIN_NAME: Record<string, string> = {
  no_mold: 'мухъл', electric_ok: 'здравина на видимите ключове и контакти', tiles_ok: 'плочки и фуги',
  riser_count: 'брой вертикални щрангове', riser_material: 'материал на щранговете', enclosed: 'усвояване на терасата',
  reading: 'измервания с уред', yard_drain: 'отводняване на двора',
}

const lowerFirst = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)
/** Drops the hints meant for the person who types: (м), (бр.). */
export const cleanLabel = (s: string) => s.replace(/\s*\((м|см|бр\.|кв\.м|бр\. в бележка|обичайно под прозореца)\)/g, '').trim()
const plainName = (i: Item) => PLAIN_NAME[i.key] ?? lowerFirst(cleanLabel(i.label).split(':')[0]!)
const isInternal = (i: Item) => i.internal === true
/** Free text, photos and references are not questions that can be left unchecked. */
const isAsked = (i: Item) => !isInternal(i) && !['text', 'photos', 'photo', 'room_ref', 'auto'].includes(i.type)
const blank = (v: AnswerValue | undefined): boolean =>
  !v ||
  ((v.t === 'number' || v.t === 'count') && v.fact == null) ||
  ((v.t === 'text' || v.t === 'choice') && !v.v.trim()) ||
  (v.t === 'multi' && v.v.length === 0) ||
  (v.t === 'dimensions' && v.fact.length == null && v.fact.width == null && v.fact.height == null)

function formatDims(d: Dims): string {
  const parts = [d.length, d.width, d.height].filter((x): x is number => x != null)
  return parts.length ? `${parts.map((p) => formatMetres(p).replace(' м', '')).join(' × ')} м` : ''
}
const formatNumber = (i: Item, n: number) => ({ m: formatMetres, cm: formatCentimetres, m2: formatArea })[numberUnit(i)](n)

/** Answer as printed text; null when there is nothing to print. */
function valueText(item: Item, v: AnswerValue | undefined): string | null {
  if (!v || blank(v)) return null
  switch (v.t) {
    case 'check': return v.v === 'yes' ? 'да' : v.v === 'no' ? 'не' : lowerFirst(item.extraAnswer ?? 'друго')
    case 'yesno': return v.v ? 'да' : 'не'
    case 'choice': case 'text': return v.v.trim()
    case 'multi': return v.v.join(', ')
    case 'count': {
      const split = Object.entries(v.split ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ')
      return `${v.fact}${split ? ` (${split})` : ''}${v.project != null ? `, по проект ${v.project}` : ''}`
    }
    case 'number': return `${formatNumber(item, v.fact!)}${v.project != null ? `, ${numberUnit(item) === 'm2' ? 'по документ' : 'по проект'} ${formatNumber(item, v.project)}` : ''}`
    case 'dimensions': return `${formatDims(v.fact)}${v.project && formatDims(v.project) ? `, по проект ${formatDims(v.project)}` : ''}`
    default: return null
  }
}

function approveAll(c: Checklist): Checklist {
  const yes = <T extends object>(x: T): T => ({ ...x, approved: true })
  return {
    ...c,
    general: c.general.map((s) => yes({ ...s, items: s.items.map(yes) })),
    blocks: Object.fromEntries(Object.entries(c.blocks).map(([k, b]) => [k, { ...b, items: b.items.map(yes) }])),
    rooms: Object.fromEntries(Object.entries(c.rooms).map(([k, r]) => [k, yes(r)])),
  }
}

/** What this inspection does not cover: other packages, question groups without approval, known gaps. */
function outOfScope(input: InspectionInput, asked: Set<string>): string[] {
  const out: string[] = []
  const missing = (scopes: VisibleScope[]) => {
    const seen = new Set<string>()
    return scopes.flatMap((s) => s.groups.flatMap((g) => g.items.filter((i) => isAsked(i) && !asked.has(`${s.scope}|${i.key}`) && !seen.has(i.key) && seen.add(i.key)).map((item) => ({ group: g, item }))))
  }
  const byPackage = missing(visibleScopes({ ...input, packageLevel: 'full' }))
  // The admin sets the package of a question or of a whole section (D9).
  const fullOnly = (m: { group: { key: string }; item: Item }) => m.item.minPackage === 'full' || input.checklist.general.some((s) => s.key === m.group.key && s.minPackage === 'full')
  const inPackage = (where: string, list: typeof byPackage) => list.length && out.push(`${where} и не са проверени: ${list.map((m) => plainName(m.item)).join(', ')}.`)
  inPackage('Влизат от пакет „Детайлна“ нагоре', byPackage.filter((m) => !fullOnly(m)))
  inPackage('Влизат само в пакет „Цялостна“', byPackage.filter(fullOnly))
  const inPackageKeys = new Set(byPackage.map((m) => m.item.key))
  const waiting = missing(visibleScopes({ ...input, packageLevel: 'full', checklist: approveAll(input.checklist) })).filter((m) => !inPackageKeys.has(m.item.key))
  // Room types without approval are listed under "not checked" with the room's own name.
  const unapprovedRooms = new Set(Object.values(input.checklist.rooms).filter((r) => !isApproved(r)).flatMap((r) => r.blocks))
  const usable = new Set(input.rooms.flatMap((r) => { const t = input.checklist.rooms[r.kind]; return t && isApproved(t) ? t.blocks : [] }))
  const own = waiting.filter((m) => !unapprovedRooms.has(m.group.key) || usable.has(m.group.key))
  const sections = new Map(input.checklist.general.filter((s) => !isApproved(s)).map((s) => [s.key, s]))
  for (const s of sections.values()) {
    const items = own.filter((m) => m.group.key === s.key)
    if (items.length) out.push(`${s.title}, не е проверявано: ${items.map((m) => plainName(m.item)).join(', ')}.`)
  }
  const single = own.filter((m) => !sections.has(m.group.key))
  if (single.length) out.push(`Не влизат във въпросника и не са проверени системно: ${single.map((m) => plainName(m.item)).join(', ')}. Ако инженерът е видял проблем, той е описан като констатация.`)
  if (input.context.propertyType === 'apartment' && ![...asked].some((k) => k.includes('|roof_cover'))) out.push('Покривът на сградата не е проверен.')
  return out
}

/**
 * Pure and deterministic: the same input always gives the same snapshot.
 * Copies named fields only, so fees, partners, contacts and internal notes cannot slip in.
 */
export function buildReport(b: BuildReportInput): ReportSnapshot {
  const { input } = b
  const answers = new AnswerIndex(input.answers)
  const scopes = visibleScopes(input)
  const asked = new Set(scopes.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => `${s.scope}|${i.key}`))))
  const byScope = new Map(scopes.map((s) => [s.scope, s]))
  const allRooms = [...input.rooms].sort((x, y) => x.sortOrder - y.sortOrder)

  // Two rooms may carry the same name; the report must tell them apart.
  const names = new Map<string, string>()
  const total = new Map<string, number>()
  for (const r of allRooms) total.set(r.name, (total.get(r.name) ?? 0) + 1)
  const used = new Map<string, number>()
  for (const r of allRooms) {
    const n = (used.get(r.name) ?? 0) + 1
    used.set(r.name, n)
    names.set(r.id, total.get(r.name)! > 1 ? `${r.name} (${n})` : r.name)
  }
  const sectionOf = (questionKey: string | null) => input.checklist.general.find((s) => s.items.some((i) => i.key === questionKey))?.title

  // A door is answered once for the whole home but belongs to the room it leads to.
  const doorRoom = new Map<string, string>()
  for (const a of input.answers)
    if (a.value.t === 'repeater')
      for (const e of a.value.entries) {
        const to = e.fields.to
        const ref = to && (to.t === 'choice' || to.t === 'text') ? to.v : null
        const room = ref && allRooms.find((r) => r.id === ref || r.name === ref)
        if (room) doorRoom.set(e.id, room.id)
      }

  const live = b.findings.filter((f) => f.active && (f.scope === 'general' || names.has(f.scope)))
  const defects = live.filter((f) => f.severity === 'red' || f.severity === 'yellow')
  const homeOf = (f: { scope: string; entryId: string | null }) => (f.scope === 'general' && f.entryId && doorRoom.get(f.entryId)) || f.scope
  const placeOf = (f: FindingInput) => {
    const home = homeOf(f)
    return home === 'general' ? (sectionOf(f.questionKey) ?? GENERAL) : names.get(home)!
  }
  const hasDefect = (scope: string, key: string, entryId?: string) =>
    defects.some((f) => f.scope === scope && f.questionKey === key && (!entryId || !f.entryId || f.entryId === entryId))
  const hasRow = (scope: string, key: string, entryId?: string) =>
    live.some((f) => f.scope === scope && f.questionKey === key && (!entryId || !f.entryId || f.entryId === entryId))
  /** The finding of one failed field says nothing about another field of the same window. */
  const hasFieldRow = (scope: string, key: string, entryId: string, field: string) =>
    live.some((f) => f.scope === scope && f.questionKey === key && (!f.entryId || f.entryId === entryId) && (!f.dedupeKey.startsWith(`${scope}|${key}.`) || f.dedupeKey.startsWith(`${scope}|${key}.${field}|`)))

  const photos = new Map(b.photos.map((p) => [p.id, p]))
  const photo = (id: string | null | undefined): ReportPhoto | null => {
    const p = id ? photos.get(id) : undefined
    return p ? { id: p.id, storageKey: p.storageKey, caption: p.caption?.trim() || null, width: p.width, height: p.height } : null
  }

  const notChecked: ReportSnapshot['notChecked'] = []
  const notes: ReportSnapshot['notes'] = []
  const ok: ReportSnapshot['ok'] = []
  const rooms: ReportRoom[] = []
  const measurements: ReportSnapshot['measurements'] = []
  const inventory: ReportSnapshot['inventory'] = []
  const greenScopes: string[] = []
  const doors = new Map<string, string[]>()
  const withoutProject: { room: string; items: string[] }[] = []

  for (const s of scopes) {
    const scopeName = s.room ? names.get(s.room.id)! : GENERAL
    const page: ReportRoom = { name: scopeName, kind: s.room?.kind ?? 'general', dimensions: null, area: null, surfaces: [], windows: [], doors: [], outlets: [], other: [] }
    const noProject: string[] = []
    /** One unit = one room, or one section of the general part (D14). */
    const units = s.room ? [s.groups] : s.groups.map((g) => [g])
    for (const groups of units) {
      const unitName = s.room ? scopeName : groups[0]!.title
      const good: string[] = []
      const goodSurfaces = new Map<string, string[]>()
      let checked = 0
      let open = false
      const unchecked = (item: string, reason: string) => {
        open = true
        notChecked.push({ room: unitName, item, reason })
      }
      for (const g of groups)
        for (const item of g.items) {
          if (isInternal(item) || g.key === 'notes' || item.type === 'photos' || item.type === 'photo') continue
          const label = cleanLabel(item.label)
          const v = answers.get(s.scope, item.key)?.value
          const reasonOf = (x: Extract<AnswerValue, { t: 'not_checked' }>) => `${NOT_CHECKED_LABEL[x.reason]}${x.detail?.trim() ? `: ${x.detail.trim()}` : ''}`
          if (v?.t === 'na') continue
          if (v?.t === 'not_checked') { unchecked(label, reasonOf(v)); continue }

          if (item.type === 'repeater') {
            if (v?.t !== 'repeater') {
              if (!OPTIONAL_BLOCKS.includes(g.key)) unchecked(label, UNMARKED)
              continue
            }
            if (v.entries.length) checked++
            v.entries.forEach((e, n) => {
              const f = (k: string) => valueText({ key: k, label: '', type: 'text' }, e.fields[k])
              if (g.key === 'measure') {
                const p = e.fields.photo
                measurements.push({
                  room: scopeName, device: f('device') ?? '', place: f('place') ?? '', value: [f('value'), f('unit')].filter(Boolean).join(' '),
                  problem: e.fields.problem?.t === 'yesno' ? e.fields.problem.v : null,
                  photo: photo(p?.t === 'photo' ? p.photoId : b.photos.find((x) => x.entryId === e.id)?.id),
                })
                return
              }
              if (g.key === 'inventory') {
                const qty = e.fields.qty
                inventory.push({ room: scopeName, name: f('name') ?? 'Без име', qty: qty?.t === 'count' ? qty.fact : null, mount: f('mount'), condition: f('condition'), works: f('works'), note: f('note') })
                return
              }
              const shown = visibleFields(item, e.fields, input)
              const leadsTo = doorRoom.get(e.id)
              const entryName = leadsTo && item.key === 'door' ? `${label} към ${names.get(leadsTo)}` : v.entries.length > 1 ? `${label} ${n + 1}` : label
              const gaps = new Map<string, string[]>()
              const text: string[] = []
              const w = e.fields.width
              const h = e.fields.height
              const size = w?.t === 'number' && w.fact != null && h?.t === 'number' && h.fact != null ? formatDims({ width: w.fact, height: h.fact }) : null
              if (size) text.push(size)
              for (const fi of shown) {
                const fv = e.fields[fi.key]
                const fl = cleanLabel(fi.label)
                if (fi.type === 'room_ref' || fv?.t === 'na' || (blank(fv) && hasNoDoor(e.fields))) continue
                if (fv?.t === 'not_checked' || blank(fv)) {
                  if (isAsked(fi)) {
                    const reason = fv?.t === 'not_checked' ? reasonOf(fv) : UNMARKED
                    gaps.set(reason, [...(gaps.get(reason) ?? []), lowerFirst(fl)])
                  }
                  continue
                }
                if (size && (fi.key === 'width' || fi.key === 'height')) continue
                const t = valueText(fi, fv)!
                text.push(['frame', 'material', 'note'].includes(fi.key) ? t : `${lowerFirst(fl)}: ${lowerFirst(t)}`)
                if (fv!.t === 'check' && fv.v === 'yes' && !hasDefect(s.scope, item.key, e.id)) good.push(`${entryName}: ${lowerFirst(fl)}`)
                if (fi.key === 'condition' && fv!.t === 'choice' && GOOD_CONDITION.includes(fv.v) && !hasDefect(s.scope, item.key, e.id)) good.push(`${entryName}: ${lowerFirst(fv.v)} състояние`)
                if (fi.key === 'condition' && fv!.t === 'choice' && fv.v === BAD_CONDITION && !hasDefect(s.scope, item.key, e.id)) {
                  open = true
                  if (!hasRow(s.scope, item.key, e.id)) notes.push({ room: unitName, text: `${entryName}: отбелязано е „${fv.v}“.` })
                }
                if (fv!.t === 'check' && fv.v === 'no') {
                  if (fi.onNo === 'finding' && !hasDefect(s.scope, item.key, e.id)) open = true
                  if (!hasFieldRow(s.scope, item.key, e.id, fi.key)) notes.push({ room: unitName, text: `${entryName}, ${lowerFirst(fl)}: отбелязано е „Не“.` })
                }
              }
              for (const [reason, list] of gaps) unchecked(`${entryName}: ${list.join(', ')}`, reason)
              if (!text.length) return
              const line = text.join(', ')
              if (item.key === 'window') page.windows.push(line)
              else if (item.key === 'door') {
                const home = leadsTo ?? s.scope
                doors.set(home, [...(doors.get(home) ?? []), line])
              } else page.other.push({ label: entryName, value: line })
            })
            continue
          }

          if (!v || blank(v)) {
            if (isAsked(item)) unchecked(label, UNMARKED)
            continue
          }
          // A plain fact, such as the kind of heating, is not a check: alone it makes nothing green.
          if (item.type === 'check' || item.type === 'condition' || item.rules?.length) checked++
          const byProject = 'project' in v ? v.project : null
          const comparable = typeof byProject === 'number' || (typeof byProject === 'object' && byProject !== null && formatDims(byProject) !== '')
          if (item.withProject && item.rules?.length && !comparable) noProject.push(lowerFirst(label.split(':')[0]!))

          if (v.t === 'check') {
            if (v.v === 'yes') {
              if (!hasDefect(s.scope, item.key)) good.push(label)
            } else if (v.v === 'extra') {
              if (item.onNo === 'finding') { if (!hasDefect(s.scope, item.key)) unchecked(label, item.extraAnswer ?? UNMARKED) }
              else page.other.push({ label, value: item.extraAnswer ?? '' })
            } else if (!hasDefect(s.scope, item.key)) {
              // A "no" never disappears: without a finding it is stated as it was marked.
              if (item.onNo === 'finding') open = true
              if (!hasRow(s.scope, item.key)) notes.push({ room: unitName, text: `${label}: отбелязано е „Не“.` })
            }
            continue
          }
          const text = valueText(item, v)
          if (!text) continue
          if (item.type === 'dimensions' && v.t === 'dimensions') {
            page.dimensions = text
            const { length: l, width: w, height: h } = v.fact
            if (l != null && w != null) page.area = formatArea(Math.round((l * w) / 10_000))
            const gaps = [l == null && 'дължина', w == null && 'широчина', h == null && 'височина'].filter(Boolean)
            if (gaps.length) unchecked(`Размери: ${gaps.join(', ')}`, UNMARKED)
          } else if (item.type === 'condition') {
            page.surfaces.push({ label, value: text })
            if (v.t === 'choice' && v.v === BAD_CONDITION && !hasDefect(s.scope, item.key)) {
              open = true
              if (!hasRow(s.scope, item.key)) notes.push({ room: unitName, text: `${label}: отбелязано е „${v.v}“.` })
            }
            if (v.t === 'choice' && GOOD_CONDITION.includes(v.v) && !hasDefect(s.scope, item.key)) goodSurfaces.set(v.v, [...(goodSurfaces.get(v.v) ?? []), label])
          } else if (v.t === 'dimensions') {
            page.other.push({ label, value: text })
            const gaps = [v.fact.width == null && 'широчина', v.fact.height == null && 'височина'].filter(Boolean)
            if (gaps.length) unchecked(`${label.split(':')[0]}: ${gaps.join(', ')}`, UNMARKED)
          } else if (g.key === SURFACE_BLOCK) page.surfaces.push({ label, value: text })
          else if (OUTLET_BLOCKS.includes(g.key)) page.outlets.push({ label, value: text })
          else page.other.push({ label, value: text })
        }
      for (const [state, list] of goodSurfaces) good.push(`${list.map((l, n) => (n ? lowerFirst(l) : l)).join(', ')}: ${lowerFirst(state)} състояние`)
      if (good.length) ok.push({ room: unitName, items: good })
      const hit = defects.some((f) => (s.room ? homeOf(f) === s.scope || f.scope === s.scope : f.scope === 'general' && groups[0]!.items.some((i) => i.key === f.questionKey)))
      if (checked > 0 && !open && !hit) greenScopes.push(unitName)
    }
    if (noProject.length) withoutProject.push({ room: scopeName, items: noProject })
    const own = s.room ? b.textOverrides[s.scope] : [b.textOverrides.general, ...s.groups.map((g) => b.textOverrides[g.key])].filter((t) => t?.trim()).join('\n')
    if (own?.trim()) page.conclusion = own.trim()
    rooms.push(page)
  }

  rooms.forEach((page, i) => { page.doors = doors.get(scopes[i]!.scope) ?? [] })
  const empty = (r: ReportRoom) => !r.dimensions && !r.conclusion && ![r.surfaces, r.windows, r.doors, r.outlets, r.other].some((l) => l.length)

  for (const r of allRooms) if (!byScope.has(r.id)) notChecked.push({ room: names.get(r.id)!, item: 'Цялото помещение', reason: 'Въпросите за този вид помещение чакат одобрение' })
  if (!input.context.hasPlan) notChecked.push({ room: GENERAL, item: 'Сравнение на размери и брой с проекта', reason: NOT_CHECKED_LABEL.no_plan })
  else for (const w of withoutProject) notChecked.push({ room: w.room, item: `Сравнение с проекта: ${w.items.join(', ')}`, reason: 'Няма данни по проект' })

  // Order: red, yellow; then the order set by a person, then the order of the questionnaire.
  const questionOrder = new Map<string, number>()
  for (const s of scopes) for (const g of s.groups) for (const i of g.items) questionOrder.set(`${s.scope}|${i.key}`, questionOrder.size)
  const scopeOrder = new Map(['general', ...allRooms.map((r) => r.id)].map((id, i) => [id, i]))
  const rank = (f: FindingInput) => [f.severity === 'red' ? 0 : f.severity === 'yellow' ? 1 : 2, f.sortOrder, scopeOrder.get(f.scope)!, questionOrder.get(`${f.scope}|${f.questionKey}`) ?? 1e6]
  const inOrder = (x: FindingInput, y: FindingInput) => {
    const [a, c] = [rank(x), rank(y)]
    for (let i = 0; i < a.length; i++) if (a[i] !== c[i]) return a[i]! - c[i]!
    return x.dedupeKey < y.dedupeKey ? -1 : x.dedupeKey > y.dedupeKey ? 1 : 0
  }
  const ruleOf = new Map(input.checklist.rules.map((r) => [r.key, r]))
  const normOf = (key: string | null) => {
    const r = key ? ruleOf.get(key) : undefined
    return r?.confirmed && r.norm && r.norm !== 'ориентир' ? r.norm : null
  }
  const ordered = [...defects].sort(inOrder)
  const findings = ordered.map((f, i): ReportFinding => ({
    number: i + 1, room: placeOf(f), title: f.title.trim(), observed: f.observed.trim(), measurement: f.measurement?.trim() || null,
    recommendation: f.recommendation?.trim() ?? '', specialist: f.specialist?.trim() || null, due: f.due,
    severity: f.severity as 'red' | 'yellow', norm: normOf(f.ruleKey), photos: f.photoIds.map(photo).filter((p): p is ReportPhoto => p !== null),
  }))
  for (const f of live.filter((x) => x.severity === 'info' || x.severity === 'green').sort(inOrder)) {
    const [title, observed, m] = [f.title.trim(), f.observed.trim(), f.measurement?.trim()]
    const body = observed && observed !== title ? `${title}: ${observed}` : title
    notes.push({ room: placeOf(f), text: m && !body.includes(m) ? `${body} (${m})` : body })
  }

  const planPhoto = photo(b.planPhotoId)
  const points = ordered.flatMap((f, i) => (f.planX != null && f.planY != null ? [{ findingNumber: i + 1, x: f.planX, y: f.planY }] : []))
  const c = input.context
  return {
    schema: 1,
    number: b.number, version: b.version, versionReason: b.versionReason?.trim() || null, issuedAt: b.issuedAt.toISOString(),
    packageLevel: input.packageLevel, packageName: b.packageName,
    property: { type: c.propertyType, stage: c.stage, construction: c.construction, areaDm2: b.property.areaDm2, floor: c.floor, city: b.property.city, district: b.property.district, address: b.property.address },
    inspectedAt: b.inspectedAt.toISOString(), engineerName: b.engineerName, reviewerName: b.reviewerName,
    company: { name: b.company.name, uic: b.company.uic, address: b.company.address, phone: b.company.phone, email: b.company.email },
    counts: { red: findings.filter((f) => f.severity === 'red').length, yellow: findings.filter((f) => f.severity === 'yellow').length, green: greenScopes.length },
    summary: b.summary?.trim() ?? '',
    plan: planPhoto && points.length ? { photo: planPhoto, points } : null,
    findings, notes, rooms: rooms.filter((r) => !empty(r)), measurements, inventory, ok, greenScopes, notChecked,
    outOfScope: outOfScope(input, asked),
    // The disclaimer always follows, so its first sentence is not printed twice.
    texts: { scope: b.scopeText.replace(NOT_A_CERTIFICATE.split('. ')[0]! + '.', '').trim(), disclaimer: NOT_A_CERTIFICATE },
  }
}

/** Keys sorted at every level: jsonb does not keep key order, the hash must survive a round trip. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x ?? null)).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(',')}}`
  return JSON.stringify(v)
}
