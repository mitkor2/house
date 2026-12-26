import { z } from 'zod'
import { normalizePhone } from './phone'
import { parseArea } from './units'

/** Shared by the public form and the server. The server never trusts the browser's checks. */
export const CONSENT_VERSION = 'draft-2026-12-26'
export const HOUR_NOT_RESERVED = 'Ще Ви се обадим, за да уточним точния час. Часът не е запазен, докато не го потвърдим.'
export const CALL_TIMES = ['По всяко време', 'Сутрин', 'Обед', 'Следобед'] as const

const opt = <const T extends readonly string[]>(...v: T) => z.enum([...v, ''] as [...T, ''])
const str = (max: number) => z.string().trim().max(max, `Най-много ${max} знака.`)

/** Every field is a string while it is being typed; '' = not answered yet. */
export const draftSchema = z.object({
  package: opt('basic', 'detailed', 'full', 'unsure'),
  propertyType: opt('apartment', 'house'),
  city: str(80),
  district: str(80),
  address: str(200),
  area: str(12),
  floor: str(4),
  stage: opt('old', 'new'),
  construction: opt('panel', 'epk', 'brick', 'monolith', 'wood_beam', 'unknown'),
  rooms: str(3),
  listingUrl: str(500),
  asap: z.boolean(),
  slots: z.array(z.object({ date: str(10), part: opt('morning', 'noon', 'afternoon') })).max(3),
  signingDeadline: str(10),
  accessBy: opt('client', 'broker', 'owner'),
  name: str(120),
  phone: str(40),
  email: str(200),
  callTime: opt(...CALL_TIMES),
  contactRole: opt('buyer', 'broker', 'agency', 'credit_consultant', 'other'),
  note: str(2000),
  consent: z.boolean(),
})
export type RequestDraft = z.infer<typeof draftSchema>
export const EMPTY_DRAFT: RequestDraft = {
  package: '', propertyType: '', city: '', district: '', address: '', area: '', floor: '', stage: '', construction: '', rooms: '', listingUrl: '',
  asap: false, slots: [{ date: '', part: '' }], signingDeadline: '', accessBy: '',
  name: '', phone: '', email: '', callTime: '', contactRole: 'buyer', note: '', consent: false,
}
export type FormFacts = {
  /** Sofia date, YYYY-MM-DD */
  today: string
  /** 1 = Monday .. 7 = Sunday */
  workingDays: number[]
}

/** ISO weekday of a real calendar date, else null. */
export function weekday(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === date ? d.getUTCDay() || 7 : null
}
const addYear = (date: string) => `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`
export const isSofiaCity = (city: string) => normalizePlace(city) === 'софия'
/** Whole number typed by a person, inside the given bounds. */
const whole = (s: string, min: number, max: number) => (/^-?\d+$/.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : null)

type Check = (d: RequestDraft, f: FormFacts, bad: (field: string, message: string) => void) => void
const CHECKS: [Check, Check, Check, Check] = [
  (d, _f, bad) => {
    if (!d.package) bad('package', 'Изберете пакет или „Не съм сигурен“.')
  },
  (d, _f, bad) => {
    if (!d.propertyType) bad('propertyType', 'Изберете вид имот.')
    if (d.city.length < 2) bad('city', 'Напишете град или село.')
    if (!d.district && isSofiaCity(d.city)) bad('district', 'Напишете квартал.')
    const area = parseArea(d.area)
    if (area === null || area < 1000 || area > 500_000) bad('area', 'Напишете площ между 10 и 5000 кв.м.')
    if (d.propertyType !== 'house' && whole(d.floor, -3, 60) === null) bad('floor', 'Напишете етаж с число. Партер е 0.')
    if (!d.stage) bad('stage', 'Изберете старо или ново строителство.')
    if (!d.construction) bad('construction', 'Изберете конструкция или „Не знам“.')
    if (whole(d.rooms, 1, 50) === null) bad('rooms', 'Напишете брой стаи с число.')
    if (d.listingUrl && !/^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(d.listingUrl)) bad('listingUrl', 'Поставете целия адрес, започва с https://')
  },
  (d, f, bad) => {
    if (!d.asap) {
      if (!d.slots.length) bad('slots.0.date', 'Изберете поне един удобен ден или „Възможно най-скоро“.')
      d.slots.forEach((s, i) => {
        const day = weekday(s.date)
        if (day === null) bad(`slots.${i}.date`, 'Изберете дата.')
        else if (s.date < f.today) bad(`slots.${i}.date`, 'Датата е минала.')
        else if (s.date > addYear(f.today)) bad(`slots.${i}.date`, 'Датата е твърде далеч.')
        else if (!f.workingDays.includes(day)) bad(`slots.${i}.date`, 'Не работим в този ден. Изберете друг.')
        else if (d.slots.findIndex((x) => x.date === s.date && x.part === s.part) !== i) bad(`slots.${i}.date`, 'Този интервал вече е избран.')
        if (!s.part) bad(`slots.${i}.part`, 'Изберете част от деня.')
      })
    }
    if (d.signingDeadline) {
      if (weekday(d.signingDeadline) === null) bad('signingDeadline', 'Проверете датата.')
      else if (d.signingDeadline < f.today) bad('signingDeadline', 'Датата е минала.')
    }
    if (!d.accessBy) bad('accessBy', 'Изберете кой ще отвори имота.')
  },
  (d, _f, bad) => {
    if (d.name.length < 2) bad('name', 'Напишете име.')
    // The name is repeated in our e-mails, so it must not carry somebody's address.
    else if (/[/\\<>@]|www\.|[a-z0-9-]{3,}\.[a-z]{2,}/i.test(d.name)) bad('name', 'Напишете само име, без адреси.')
    if (!normalizePhone(d.phone)) bad('phone', 'Проверете телефона, например 0888 123 456.')
    if (d.email && !z.email().safeParse(d.email).success) bad('email', 'Проверете имейла.')
    if (!d.contactRole) bad('contactRole', 'Изберете роля.')
    if (!d.consent) bad('consent', 'Нужно е съгласие, за да се свържем с Вас.')
  },
]

export type FormErrors = Record<string, string>
/** Problems of one step (0..3), keyed by field path. */
export function stepErrors(step: number, draft: RequestDraft, facts: FormFacts): FormErrors {
  const out: FormErrors = {}
  const parsed = draftSchema.safeParse(draft)
  CHECKS[step as 0 | 1 | 2 | 3](parsed.success ? parsed.data : draft, facts, (k, m) => { out[k] ??= m })
  return out
}
/** First step with a problem, or 4 when everything is filled in. */
export function firstInvalidStep(draft: RequestDraft, facts: FormFacts): number {
  for (let i = 0; i < 4; i++) if (Object.keys(stepErrors(i, draft, facts)).length) return i
  return 4
}
const STEP_OF: Record<string, number> = Object.fromEntries([
  ['package', 0],
  ...['propertyType', 'city', 'district', 'address', 'area', 'floor', 'stage', 'construction', 'rooms', 'listingUrl'].map((k) => [k, 1]),
  ...['asap', 'slots', 'signingDeadline', 'accessBy'].map((k) => [k, 2]),
])
export const stepOfField = (path: string) => STEP_OF[path.split('.')[0]!] ?? 3

/** What the server accepts: the draft plus the referral code and the trap field. */
export const submissionSchema = (facts: FormFacts) =>
  draftSchema
    .extend({
      ref: z.string().trim().max(60).default(''),
      /** Honeypot: invisible to people. */
      extra: z.string().max(2000).default(''),
    })
    .superRefine((d, ctx) => {
      for (const check of CHECKS) check(d, facts, (field, message) => ctx.addIssue({ code: 'custom', message, path: field.split('.') }))
    })

const ALIAS: Record<string, string> = { sofia: 'софия', pernik: 'перник', samokov: 'самоков', bankya: 'банкя' }
/** "гр. София" -> "софия" */
export function normalizePlace(s: string): string {
  const v = s.toLowerCase().replace(/[„“"'.,]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(гр|град|с|село|община|общ|обл)\s+/, '')
  return ALIAS[v] ?? v
}
/** "Лозен, Софийска област" is inside when any part is a listed region. */
export function inRegion(city: string, regions: string[]): boolean {
  const known = new Set(regions.map(normalizePlace))
  return known.has(normalizePlace(city)) || city.split(/[,;(]/).some((p) => known.has(normalizePlace(p.replace(')', ''))))
}
/** Same place written slightly differently gives the same key. */
export function addressKey(p: { city: string; district?: string | null; address?: string | null }): string {
  const squash = (s: string) => s.toLowerCase().replace(/(^|\s)(ул|улица|бул|булевард|ж\s*\.?\s*к|жк|кв|бл|блок|вх|вход|ап|апартамент|ет|етаж|номер|no)(?=[\s.\d№]|$)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '')
  // The street decides; the district only when no street was given.
  return `${normalizePlace(p.city)}|${p.address ? squash(p.address) : `~${squash(p.district ?? '')}`}`
}
