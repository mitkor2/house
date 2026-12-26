import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { parseChecklist } from '@/domain/checklist/schema'
import type { AnswerRecord, AnswerValue, InspectionContext, Item, Package, Room } from '@/domain/checklist/types'
import { visibleScopes, type InspectionInput } from '@/domain/checklist/visibility'
import type { BuildReportInput, FindingInput, PhotoInput } from '@/domain/report/build'

/** Everything here is invented: the home, the people and the defects. Pictures are drawings labelled „примерна снимка“. */
export const CANARY = { feeCents: 77_771, partnerDiscountCents: 77_772, discountCents: 77_773, internal: 'КАНАРЧЕ-ВЪТРЕШНО', phone: '+359888777123', email: 'canary-client@test.invalid', partner: 'КАНАРЧЕ-ПАРТНЬОР' }
export const LINK_DAYS_SCOPE = 'Докладът описва видимото състояние на достъпните части в деня на огледа. Не разглобяваме елементи и не местим мебели. Скритите инсталации и конструкции не са част от огледа.'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const ROOM = { corridor: uuid(1), kitchen: uuid(2), bed1: uuid(3), bed2: uuid(4), bath: uuid(5), wc: uuid(6), terrace: uuid(7) }
export const exampleRooms: Room[] = [
  { id: ROOM.corridor, kind: 'corridor', name: 'Коридор', sortOrder: 1 },
  { id: ROOM.kitchen, kind: 'kitchen_living', name: 'Кухня с дневна', sortOrder: 2 },
  { id: ROOM.bed1, kind: 'bedroom', name: 'Спалня 1', sortOrder: 3 },
  { id: ROOM.bed2, kind: 'bedroom', name: 'Спалня 2', sortOrder: 4 },
  { id: ROOM.bath, kind: 'bath_toilet', name: 'Баня с тоалетна', sortOrder: 5 },
  { id: ROOM.wc, kind: 'toilet', name: 'Тоалетна', sortOrder: 6 },
  { id: ROOM.terrace, kind: 'terrace', name: 'Тераса', sortOrder: 7 },
]
export const exampleContext: InspectionContext = { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 4, above20m: false, hasGas: false, hasPlan: false }

const DIMS: Record<string, [number, number, number]> = {
  [ROOM.corridor]: [4200, 1250, 2510], [ROOM.kitchen]: [6100, 3850, 2510], [ROOM.bed1]: [4150, 3200, 2510], [ROOM.bed2]: [3600, 2850, 2510],
  [ROOM.bath]: [2300, 1700, 2450], [ROOM.wc]: [1400, 950, 2450], [ROOM.terrace]: [3200, 1150, 2510],
}
const num = (fact: number): AnswerValue => ({ t: 'number', fact })
const choice = (v: string): AnswerValue => ({ t: 'choice', v })
const yes: AnswerValue = { t: 'check', v: 'yes' }
const text = (v: string): AnswerValue => ({ t: 'text', v })

const WINDOW_ENTRY: Record<string, string> = { [ROOM.kitchen]: uuid(101), [ROOM.bed1]: uuid(102), [ROOM.bed2]: uuid(103), [ROOM.bath]: uuid(104) }
const OVERRIDES: Record<string, AnswerValue> = {
  'general|heating': { t: 'multi', v: ['ТЕЦ', 'Климатици'] },
  'general|area': { t: 'number', fact: 6180, project: 6200 },
  'general|entry_size': { t: 'dimensions', fact: { width: 900, height: 2020 } },
  'general|entry_note': text('Горната ключалка заяжда леко при заключване.'),
  'general|pe': { t: 'not_checked', reason: 'no_device' },
  'general|hatches': { t: 'not_checked', reason: 'behind_furniture' },
  'general|act16': { t: 'not_checked', reason: 'other', detail: 'продавачът ще го представи допълнително' },
  'general|energy': { t: 'check', v: 'no' },
  'general|labels': { t: 'check', v: 'no' },
  'general|parking': { t: 'check', v: 'extra' },
  'general|layout': { t: 'not_checked', reason: 'no_plan' },
  'general|breakers': { t: 'count', fact: 11 },
  'general|orientation': { t: 'multi', v: ['ЮИ'] },
  [`${ROOM.kitchen}|dw_water`]: { t: 'check', v: 'no' },
  [`${ROOM.kitchen}|hob`]: { t: 'not_checked', reason: 'behind_furniture' },
  [`${ROOM.kitchen}|radiators`]: { t: 'count', fact: 1 },
  [`${ROOM.bed2}|floor`]: choice('Компрометирано'),
  [`${ROOM.bath}|ceiling`]: choice('Задоволително'),
  [`${ROOM.bath}|has_vent`]: { t: 'check', v: 'no' },
  [`${ROOM.bath}|floor_type`]: choice('Гранитогрес / плочки'),
  [`${ROOM.terrace}|railing_h`]: num(1010),
  [`${ROOM.terrace}|railing_gap`]: num(90),
  [`${ROOM.wc}|window`]: { t: 'na' },
  [`${ROOM.kitchen}|item`]: { t: 'repeater', entries: [
    { id: uuid(121), fields: { name: text('Хладилник с фризер'), qty: { t: 'count', fact: 1 }, mount: choice('Свободно стоящ'), condition: choice('Добро'), works: choice('Да') } },
    { id: uuid(122), fields: { name: text('Аспиратор над плота'), qty: { t: 'count', fact: 1 }, mount: choice('Вграден'), condition: choice('Задоволително'), works: choice('Не е проверено'), note: text('няма ток към извода в деня на огледа') } },
  ] },
}
function defaultAnswer(scope: string, i: Item): AnswerValue | null {
  const o = OVERRIDES[`${scope}|${i.key}`]
  if (o) return o
  switch (i.type) {
    case 'check': return yes
    case 'count': return { t: 'count', fact: i.key === 'lights' ? 2 : i.key === 'sockets' ? 4 : 1, ...(i.key === 'lights' ? { split: { таван: 1, стена: 1 } } : {}) }
    case 'number': return num(i.key === 'narrowest' ? 1250 : i.key === 'wc_axis' ? 420 : 750)
    case 'dimensions': { const [length, width, height] = DIMS[scope] ?? [3000, 2000, 2510]; return { t: 'dimensions', fact: { length: length!, width: width!, height: height! } } }
    case 'choice': return choice(i.key === 'intercom_type' ? 'Домофон' : i.key === 'floor_type' ? 'Ламинат' : i.options![0]!)
    case 'condition': return choice('Добро')
    case 'multi': return { t: 'multi', v: [i.options![1]!] }
    case 'repeater':
      if (i.key === 'door')
        return { t: 'repeater', entries: ([ROOM.kitchen, ROOM.bed1, ROOM.bed2, ROOM.bath, ROOM.wc] as string[]).map((r, n) => ({ id: uuid(110 + n), fields: { to: choice(r), width: num(700), height: num(1980), material: choice('Дървена'), condition: choice(n === 2 ? 'Задоволително' : 'Добро'), trim: choice('Добро') } })) }
      if (i.key === 'window' && WINDOW_ENTRY[scope])
        return { t: 'repeater', entries: [{ id: WINDOW_ENTRY[scope]!, fields: { width: num(scope === ROOM.bath ? 600 : 1450), height: num(scope === ROOM.bath ? 500 : 1400), sill: num(900), frame: choice('ПВЦ'), works: scope === ROOM.bed1 ? { t: 'check', v: 'no' } : yes, net: choice('Има'), shutter: choice('Няма') } }] }
      return null
    default: return null
  }
}
export const loadChecklist = () => {
  const c = parseChecklist(JSON.parse(readFileSync('checklist.json', 'utf8')))
  c.rooms.storage!.approved = true
  return c
}
/** Answers every visible question; repeats because some answers open further questions. */
export function exampleInput(level: Package = 'detailed', over: { context?: Partial<InspectionContext>; rooms?: Room[]; answers?: Record<string, AnswerValue | null> } = {}): InspectionInput {
  const input: InspectionInput = { checklist: loadChecklist(), context: { ...exampleContext, ...over.context }, packageLevel: level, rooms: over.rooms ?? exampleRooms, answers: [] }
  const answers = new Map<string, AnswerRecord>()
  for (let round = 0; round < 4; round++) {
    for (const s of visibleScopes(input))
      for (const g of s.groups)
        for (const i of g.items) {
          const k = `${s.scope}|${i.key}`
          if (answers.has(k)) continue
          const v = over.answers && k in over.answers ? over.answers[k] : defaultAnswer(s.scope, i)
          if (v) answers.set(k, { scope: s.scope, questionKey: i.key, value: v })
        }
    input.answers = [...answers.values()]
  }
  input.answers.push({ scope: ROOM.bath, questionKey: 'notes', value: text(CANARY.internal), note: CANARY.internal })
  input.answers.push({ scope: 'general', questionKey: 'meter_no', value: text(`${CANARY.internal} 123`) })
  return input
}

const finding = (f: Partial<FindingInput> & Pick<FindingInput, 'scope' | 'questionKey' | 'title' | 'observed' | 'severity'>): FindingInput => ({
  dedupeKey: `${f.scope}|${f.questionKey}|${f.ruleKey ?? 'answer'}`, ruleKey: null, entryId: null, measurement: null, recommendation: null, specialist: null, due: null, sortOrder: 0, active: true, planX: null, planY: null, photoIds: [], ...f,
})
export const PHOTO = { rail: uuid(201), rail2: uuid(202), vent: uuid(203), window: uuid(204), floor: uuid(205), labels: uuid(206), plan: uuid(210) }
export const exampleFindings: FindingInput[] = [
  finding({ scope: ROOM.bed1, questionKey: 'window', entryId: uuid(102), title: 'Прозорецът не прилепва', observed: 'Крилото опира в долния край и остава луфт. Усеща се течение откъм долния ъгъл.', recommendation: 'Регулирайте обкова и сменете уплътненията. Ако течението остане, поискайте оглед от фирма за дограма.', specialist: 'Фирма за дограма', due: 'within_month', severity: 'yellow', photoIds: [PHOTO.window], planX: 0.72, planY: 0.12 }),
  finding({ scope: ROOM.terrace, questionKey: 'railing_h', ruleKey: 'railing_height', title: 'Нисък парапет', observed: 'Парапетът е по-нисък от проверявания минимум. Закрепен е здраво.', measurement: '1,01 м при минимум 1,05 м', recommendation: 'Не допускайте деца сами на терасата. Преди нанасяне увеличете височината на парапета.', specialist: 'Майстор на метални конструкции', due: 'before_moving_in', severity: 'red', photoIds: [PHOTO.rail, PHOTO.rail2], planX: 0.2, planY: 0.1 }),
  finding({ scope: ROOM.bath, questionKey: 'has_vent', ruleKey: 'no_vent_no_window', title: 'Вентилацията не работи', observed: 'Решетката е монтирана, но листът хартия не се задържа. Има прозорец.', recommendation: 'Попитайте продавача кога е чистен каналът и поискайте почистване или вентилатор.', specialist: 'Фирма за вентилация', due: 'before_signing', severity: 'yellow', photoIds: [PHOTO.vent], planX: 0.62, planY: 0.78 }),
  finding({ scope: ROOM.bed2, questionKey: 'floor', ruleKey: 'bad_condition', title: 'Подът е компрометиран', observed: 'Ламинатът е повдигнат на площ около 1 кв.м до прозореца и пружинира при стъпване.', recommendation: 'Предвидете смяна на настилката. При свалянето проверете замазката отдолу.', specialist: 'Майстор на подови настилки', due: 'at_renovation', severity: 'yellow', photoIds: [PHOTO.floor], planX: 0.85, planY: 0.6 }),
  finding({ scope: 'general', questionKey: 'labels', title: 'Кръговете в таблото не са надписани', observed: 'Няма надписи до автоматите.', recommendation: 'Поискайте електротехник да надпише кръговете.', specialist: 'Електротехник', due: 'within_month', severity: 'yellow', photoIds: [PHOTO.labels] }),
  ...exampleRooms.filter((r) => r.kind !== 'terrace').map((r) => finding({ scope: r.id, questionKey: 'room_size', ruleKey: 'min_height', title: 'Светла височина', observed: 'Височината е обичайна за сгради от този период.', measurement: DIMS[r.id]![2] === 2510 ? '2,51 м' : '2,45 м', severity: 'info' })),
  finding({ scope: 'general', questionKey: 'energy', title: 'Сертификат за енергийна ефективност', observed: 'Не е наличен.', severity: 'info' }),
  finding({ scope: ROOM.kitchen, questionKey: 'dw_water', title: 'Извод за съдомиялна', observed: 'Няма извод за вода и сифон.', severity: 'info' }),
  finding({ scope: ROOM.kitchen, questionKey: 'gas', title: 'ОТПАДНАЛА КОНСТАТАЦИЯ', observed: 'Вече не важи.', severity: 'red', active: false }),
]

const SHAPES: Record<string, string> = {
  [PHOTO.rail]: '<g stroke="#17334f" stroke-width="16"><path d="M60 250H740M60 520H740"/>' + Array.from({ length: 12 }, (_, i) => `<path d="M${90 + i * 56} 250V520"/>`).join('') + '</g>',
  [PHOTO.rail2]: '<path d="M120 90V520M120 520H700" stroke="#17334f" stroke-width="14" fill="none"/><rect x="180" y="180" width="60" height="340" fill="#D2A57A"/>',
  [PHOTO.vent]: '<rect x="260" y="140" width="280" height="280" fill="#fff" stroke="#17334f" stroke-width="12"/>' + [190, 240, 290, 340].map((y) => `<path d="M290 ${y}H510" stroke="#17334f" stroke-width="14"/>`).join(''),
  [PHOTO.window]: '<rect x="200" y="100" width="400" height="380" fill="#dbe7ef" stroke="#17334f" stroke-width="18"/><path d="M400 100V480" stroke="#17334f" stroke-width="14"/><circle cx="560" cy="450" r="60" fill="none" stroke="#A83232" stroke-width="10"/>',
  [PHOTO.floor]: [160, 250, 340, 430].map((y) => `<path d="M40 ${y}H760" stroke="#A97C50" stroke-width="10"/>`).join('') + '<path d="M300 340Q400 270 500 340" stroke="#A83232" stroke-width="12" fill="none"/>',
  [PHOTO.labels]: '<rect x="180" y="150" width="440" height="280" fill="#fff" stroke="#17334f" stroke-width="12"/>' + [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${215 + i * 64}" y="230" width="44" height="110" fill="#17334f"/>`).join(''),
}
const PLAN_SVG = '<rect x="40" y="40" width="1120" height="720" fill="#fff" stroke="#0B2239" stroke-width="14"/><path d="M480 40V400M820 40V760M40 400H820M40 560H480M480 520V760M820 400H1160" stroke="#0B2239" stroke-width="10" fill="none"/>'
export async function placeholder(id: string): Promise<Buffer> {
  const plan = id === PHOTO.plan
  const [w, h] = plan ? [1200, 800] : [800, 600]
  const label = plan ? 'примерен чертеж' : 'примерна снимка'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#F3EDE5"/>${plan ? PLAN_SVG : (SHAPES[id] ?? '')}<text x="50%" y="${h - 14}" font-family="sans-serif" font-size="30" text-anchor="middle" fill="#80592F">${label}</text></svg>`
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()
}
const CAPTION: Record<string, string> = { [PHOTO.rail]: 'Парапет, общ вид', [PHOTO.rail2]: 'Измерване от пода до горния ръб' }
export const examplePhotos: PhotoInput[] = Object.values(PHOTO).map((id) => ({ id, storageKey: `report/${id}.jpg`, caption: CAPTION[id] ?? null, width: id === PHOTO.plan ? 1200 : 800, height: id === PHOTO.plan ? 800 : 600, scope: 'general', questionKey: null, entryId: null }))

export function exampleReport(over: Partial<BuildReportInput> = {}): BuildReportInput {
  return {
    number: 'HC-2026-0001', version: 1, versionReason: null, issuedAt: new Date('2026-11-18T09:00:00Z'), inspectedAt: new Date('2026-11-17T08:30:00Z'),
    input: exampleInput(), packageName: 'Детайлна', property: { areaDm2: 6200, city: 'София', district: 'Примерен квартал', address: 'ул. Измислена 12, вх. Б, ап. 34' },
    engineerName: 'Иво Примеров', reviewerName: 'Рая Образцова', company: { name: '', uic: '', address: '', phone: '', email: '' },
    summary: 'Жилището е в добро общо състояние, без видими признаци за проблем с конструкцията. Парапетът на терасата е нисък и трябва да се повиши преди нанасяне. Вентилацията в банята и подът във втората спалня искат внимание.',
    scopeText: LINK_DAYS_SCOPE, textOverrides: { [ROOM.kitchen]: 'Помещението е светло и готово за ползване. Аспираторът да се провери при включен ток.' }, planPhotoId: PHOTO.plan,
    findings: exampleFindings, photos: examplePhotos, ...over,
  }
}
export const newId = randomUUID
