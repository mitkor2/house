import 'server-only'
import { SEVERITY_LABEL } from '@/domain/labels'
import { getSetting } from '../settings'

/**
 * Optional smoother wording for a finding (docs/PROMPT.md, section 8). Off by default and without a provider:
 * nothing here opens a connection. A provider may only rephrase; it never sees the client, never sets a level,
 * never creates a finding, and its text is shown beside the original until a person accepts it.
 */
export type SuggestionPayload = { title: string; observed: string; measurement: string | null; level: string; note: string | null }
export interface TextSuggester {
  suggest(payload: SuggestionPayload): Promise<{ observed: string }>
}
export type SuggestionResult =
  | { status: 'off' | 'not_configured'; message: string }
  | { status: 'ok'; original: string; suggestion: string }

const PATTERNS: [RegExp, string][] = [
  [/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.\p{L}{2,}/giu, '[имейл]'],
  [/(?:https?:\/\/|www\.)\S+/gi, '[връзка]'],
  // Seven or more digits, however spaced: phones and document numbers. Measurements are shorter.
  [/(?:\+|\b)\d(?:[\s().-]?\d){6,}/g, '[номер]'],
  [/(?<!\p{L})(?:ул|бул|ж\.\s?к|жк|кв)\.?\s*[„"]?\p{Lu}[\p{L}\d-]*(?:\s+\p{Lu}[\p{L}-]*)*[“"]?(?:\s*№?\s*\d+\p{L}?)?/gu, '[адрес]'],
]
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `identifying` holds every known name, phone and address of the request; whole values and their words are removed. */
export function buildSuggestionPayload(
  f: { title: string; observed: string; measurement: string | null; severity: keyof typeof SEVERITY_LABEL; note: string | null },
  identifying: (string | null | undefined)[],
): SuggestionPayload {
  const known = [...new Set(identifying.flatMap((v) => (v?.trim() ? [v.trim(), ...v.trim().split(/[\s,„“"]+/)] : [])))]
    .filter((w) => w.length >= 3).sort((a, b) => b.length - a.length)
  const clean = (s: string) => {
    let out = s
    for (const w of known) out = out.replace(new RegExp(`(?<![\\p{L}\\d])${escape(w)}(?![\\p{L}\\d])`, 'giu'), '[скрито]')
    for (const [re, to] of PATTERNS) out = out.replace(re, to)
    return out
  }
  return { title: clean(f.title), observed: clean(f.observed), measurement: f.measurement && clean(f.measurement), level: SEVERITY_LABEL[f.severity], note: f.note && clean(f.note) }
}

/** No provider is chosen (DECISIONS). When one is, it is returned from here. */
const provider = (): TextSuggester | null => null

export async function suggestText(payload: SuggestionPayload): Promise<SuggestionResult> {
  if (!(await getSetting('aiSuggestions'))) return { status: 'off', message: 'Предложенията от AI са изключени.' }
  const p = provider()
  if (!p) return { status: 'not_configured', message: 'Помощта от AI не е настроена: няма избран доставчик.' }
  return { status: 'ok', original: payload.observed, suggestion: (await p.suggest(payload)).observed }
}
