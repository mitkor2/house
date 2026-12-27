import { formatScaled, parseScaled } from '../units'
import type { NumberUnit } from './types'

/** 'count' = whole pieces; the rest are stored as mm or dm2. */
export type InputUnit = NumberUnit | 'count'
const DECIMALS: Record<InputUnit, number> = { m: 3, cm: 1, m2: 2, count: 0 }
export const UNIT_LABEL: Record<InputUnit, string> = { m: 'м', cm: 'см', m2: 'кв.м', count: 'бр.' }
/** Same limit as answerValueSchema. */
const MAX = 10_000_000

export type ParsedInput = { ok: true; value: number | null; warning?: string } | { ok: false; error: string }

/** Empty text clears the value; anything unreadable is an error that must stay on screen. */
export function parseInput(text: string, unit: InputUnit): ParsedInput {
  const s = text.trim()
  if (!s) return { ok: true, value: null }
  if (unit === 'count' && !/^\d+$/.test(s)) return { ok: false, error: 'Въведете цяло число.' }
  const value = parseScaled(s, DECIMALS[unit])
  if (value === null) return { ok: false, error: `Не е число. Пример: ${unit === 'count' ? '4' : unit === 'cm' ? '9,5' : '2,51'}` }
  if (value > MAX || (unit === 'count' && value > 999)) return { ok: false, error: 'Числото е твърде голямо.' }
  // Centimetres typed as metres would hide a low railing, so this is refused and not only pointed out.
  if (unit === 'm' && value > 30_000) return { ok: false, error: 'Над 30 м. Мярката е в метри, например 0,90.' }
  if (unit === 'cm' && value > 1_000) return { ok: true, value, warning: 'Над 1 м. Мярката е в сантиметри, проверете я.' }
  return { ok: true, value }
}
export const formatInput = (value: number | null | undefined, unit: InputUnit) =>
  value === null || value === undefined ? '' : formatScaled(value, DECIMALS[unit], unit === 'm' ? 2 : 0)
