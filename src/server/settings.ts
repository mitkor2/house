import 'server-only'
import { z } from 'zod'
import { db, type Tx } from './db'

const text = z.string().max(4000)
/** Every admin-editable setting with its default. Empty strings mean "за попълване". */
export const SETTINGS = {
  vatRateBp: z.number().int().min(0).max(10_000).default(2000),
  workingHours: z.object({ days: z.array(z.number().int().min(1).max(7)), from: z.string(), to: z.string() }).default({ days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '19:00' }),
  travelMinutes: z.number().int().min(0).max(480).default(45),
  /** Lowercase region/city names that count as inside the service area. */
  regions: z.array(z.string()).default(['софия', 'софийска област', 'перник', 'банкя', 'божурище', 'костинброд', 'сливница', 'самоков', 'елин пелин', 'своге', 'ботевград', 'ихтиман', 'костенец', 'правец', 'етрополе', 'пирдоп', 'златица', 'драгоман', 'годеч', 'долна баня', 'нови искър', 'бухово']),
  /** Null = not decided; the admin sees a warning. */
  retentionMonths: z.number().int().min(1).max(240).nullable().default(null),
  reportLinkDays: z.number().int().min(1).max(3650).default(365),
  contactPhone: z.string().default('+359884547882'),
  company: z.object({ name: text, uic: text, address: text, phone: text, email: text }).default({ name: '', uic: '', address: '', phone: '', email: '' }),
  teamEmail: z.string().default(''),
  reportScopeText: text.default('Докладът описва видимото състояние на достъпните части в деня на огледа. Не разглобяваме елементи и не местим мебели. Скритите инсталации и конструкции не са част от огледа.'),
  aiSuggestions: z.boolean().default(false),
  /** Overrides of the default message templates, keyed by template name. */
  messageTemplates: z.record(z.string(), z.object({ subject: z.string().max(200), body: text })).default({}),
} as const
export type SettingKey = keyof typeof SETTINGS
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>

export async function getSetting<K extends SettingKey>(key: K, tx: Tx = db): Promise<SettingValue<K>> {
  const row = await tx.setting.findUnique({ where: { key } })
  return SETTINGS[key].parse(row?.value ?? undefined) as SettingValue<K>
}
export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>, tx: Tx = db) {
  const parsed = SETTINGS[key].parse(value)
  if (parsed === null) await tx.setting.deleteMany({ where: { key } })
  else await tx.setting.upsert({ where: { key }, create: { key, value: parsed }, update: { value: parsed } })
}
