/** Shape of checklist.json and of the answers given to it. Pure; shared by server and device. */
export type Package = 'basic' | 'detailed' | 'full'
export type Severity = 'red' | 'yellow' | 'green' | 'info'
export type QuestionType =
  | 'check' | 'count' | 'number' | 'dimensions' | 'dimensions2' | 'choice' | 'multi' | 'condition'
  | 'text' | 'photos' | 'photo' | 'repeater' | 'room_ref' | 'yesno' | 'auto'

/** "yes" | [..any of..] | true | ">0"; keys: answer:<key>, field:<key>, property.<field>, stage */
export type ShowIf = Record<string, string | boolean | string[]>

export type Item = {
  key: string
  label: string
  type: QuestionType
  src?: number[]
  options?: string[]
  fields?: Item[]
  onNo?: 'finding' | 'info'
  severity?: 'red' | 'yellow'
  extraAnswer?: string
  withProject?: boolean
  split?: string[]
  min?: number
  rules?: string[]
  showIf?: ShowIf
  minPackage?: Package
  askIn?: string[]
  enabled?: boolean
  onlyFor?: string
  internal?: boolean
  affectsFindings?: boolean
  removedInSource?: boolean
  note?: string
  /** Added outside the team's checklist: asked only once an admin sets approved = true. */
  proposed?: boolean
  draft?: boolean
  approved?: boolean
}
export type Section = Pick<Item, 'key' | 'showIf' | 'minPackage' | 'draft' | 'proposed' | 'approved' | 'enabled' | 'note'> & { title: string; items: Item[] }
export type Block = { title: string; items: Item[] }
export type RoomType = {
  title: string
  blocks: string[]
  repeatable?: boolean
  replaces?: string[]
  /** rule keys not applied here */
  skip?: string[]
  proposed?: boolean
  draft?: boolean
  approved?: boolean
  min?: number
  note?: string
}
export type RuleDef = {
  key: string
  text: string
  params?: Record<string, number>
  severity: Severity | { new: Severity; old: Severity }
  needs?: string
  norm?: string
  note?: string
  /** A norm is quoted in reports only when an engineer has confirmed it. */
  confirmed: boolean
}
export type Checklist = {
  version: string
  source: string
  answers: Record<string, string>
  conventions: string[]
  conditionScale: string[]
  general: Section[]
  blocks: Record<string, Block>
  rooms: Record<string, RoomType>
  rules: RuleDef[]
}

/** Confirmed by the engineer before the questions. */
export type InspectionContext = {
  propertyType: 'apartment' | 'house'
  stage: 'old' | 'new'
  construction: 'panel' | 'epk' | 'brick' | 'monolith' | 'wood_beam' | 'unknown'
  floor: number | null
  /** Terrace level above 20 m */
  above20m: boolean
  hasGas: boolean
  hasPlan: boolean
}
export type Room = { id: string; kind: string; name: string; sortOrder: number }

export type NotCheckedReason = 'no_access' | 'behind_furniture' | 'no_device' | 'no_plan' | 'other'
/** 'na' and 'not_checked' are valid for every question type. Numbers are integers, see domain/units. */
export type AnswerValue =
  | { t: 'na' }
  | { t: 'not_checked'; reason: NotCheckedReason; detail?: string }
  | { t: 'check'; v: 'yes' | 'no' | 'extra' }
  | { t: 'count'; fact: number | null; project?: number | null; split?: Record<string, number> }
  | { t: 'number'; fact: number | null; project?: number | null }
  | { t: 'dimensions'; fact: Dims; project?: Dims }
  | { t: 'choice'; v: string }
  | { t: 'multi'; v: string[] }
  | { t: 'text'; v: string }
  | { t: 'yesno'; v: boolean }
  /** 'photos'/'photo' questions: ids live in the photos table; photo fields keep the id here. */
  | { t: 'photo'; photoId: string }
  | { t: 'repeater'; entries: { id: string; fields: Record<string, AnswerValue> }[] }
/** mm; dimensions2 uses width and height only */
export type Dims = { length?: number | null; width?: number | null; height?: number | null }

/** scope 'general' or a room id */
export type AnswerRecord = { scope: string; questionKey: string; value: AnswerValue; note?: string | null }

export type NumberUnit = 'm' | 'cm' | 'm2'
/** Lengths are stored in mm and areas in dm2 whatever unit the label asks for. */
export function numberUnit(item: Pick<Item, 'label'>): NumberUnit {
  if (item.label.includes('(кв.м)')) return 'm2'
  return item.label.includes('(см)') ? 'cm' : 'm'
}
