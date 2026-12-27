import { z } from 'zod'
import { normalizePhone } from './phone'

/** Shared by the public form, the form for a phone call and the server. The server never trusts the browser's checks. */
export const CONSENT_VERSION = 'draft-2026-12-26'
/** Stored instead of a consent version when somebody of the team wrote the request down during a call. */
export const BY_PHONE = 'phone'

const str = (max: number) => z.string().trim().max(max, `Най-много ${max} знака.`)
/** Who to call and about what. Everything else is asked in the call. */
const contact = {
  name: str(120).min(2, 'Напишете име.')
    // The name is repeated in our e-mails, so it must not carry somebody's address.
    .refine((v) => !/[/\\<>@]|www\.|[a-z0-9-]{3,}\.[a-z]{2,}/i.test(v), 'Напишете само име, без адреси.'),
  phone: str(40).refine((v) => normalizePhone(v), 'Проверете телефона, например 0888 123 456.'),
  note: str(2000).default(''),
}
export const callRequestSchema = z.object(contact)
export type CallRequest = z.input<typeof callRequestSchema>

export const siteRequestSchema = z.object({
  ...contact,
  consent: z.boolean().refine((v) => v, 'Нужно е съгласие, за да се свържем с Вас.'),
  /** The package whose button was pressed, if any; an unknown one is dropped by the server. */
  package: z.string().max(40).default(''),
  /** Code of the partner whose link was opened. */
  ref: z.string().trim().max(60).default(''),
  /** Honeypot: invisible to people. */
  extra: z.string().max(2000).default(''),
})
export type SiteRequest = z.input<typeof siteRequestSchema>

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
