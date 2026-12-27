import { TEMPLATES as ALL } from '@/domain/messages'

/** Pure data: safe to import anywhere. {линк} is replaced only while sending; message_log keeps LINK_MARK instead. */
export const LINK_MARK = '[личен линк]'
export const TEMPLATES = ALL

const TOKEN = /\{[\p{L}_]+\}/gu
/** Tokens typed by an admin that this template does not know (they would be printed as they are). */
export const unknownPlaceholders = (name: string, text: string): string[] =>
  [...new Set(text.match(TOKEN) ?? [])].filter((t) => !TEMPLATES[name]?.placeholders.includes(t))

/** One pass, so a value that looks like a token is never expanded. */
export const fill = (text: string, values: Record<string, string>): string => text.replace(TOKEN, (t) => values[t] ?? t)
