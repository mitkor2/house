import { formatArea, formatEuro } from './units'

const DAYS = ['понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота', 'неделя']
/** Regions are stored in lower case: "елин пелин" -> "Елин Пелин", "софийска област" -> "Софийска област". */
export const placeName = (s: string) => s.replace(/(^|\s)(?!област)\p{L}/gu, (c) => c.toUpperCase())
/** [1..6] -> "от понеделник до събота" */
export function formatDays(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b)
  if (!d.length) return ''
  const run = d.every((x, i) => i === 0 || x === d[i - 1]! + 1)
  return run && d.length > 2 ? `от ${DAYS[d[0]! - 1]} до ${DAYS[d.at(-1)! - 1]}` : d.map((x) => DAYS[x - 1]).join(', ')
}
/** +359884547882 -> "+359 884 547 882" */
export const internationalPhone = (e164: string) => e164.replace(/^(\+359)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4')

type Tier = { propertyType: 'apartment' | 'house'; areaOverDm2: number | null; areaUpToDm2: number | null; grossCents: number }
export function tierLabel(t: Omit<Tier, 'grossCents'>): string {
  const type = t.propertyType === 'house' ? 'Къща' : 'Апартамент'
  if (t.areaOverDm2 !== null && t.areaUpToDm2 !== null) return `${type} над ${formatArea(t.areaOverDm2)} до ${formatArea(t.areaUpToDm2)}`
  if (t.areaOverDm2 !== null) return `${type} над ${formatArea(t.areaOverDm2)}`
  return t.areaUpToDm2 !== null ? `${type} до ${formatArea(t.areaUpToDm2)}` : type
}
/** "От 180 €" when prices differ, "180 €" when there is one, null = "По запитване". */
export function fromPrice(tiers: Tier[]): string | null {
  if (!tiers.length) return null
  const min = Math.min(...tiers.map((t) => t.grossCents))
  return tiers.every((t) => t.grossCents === min) ? formatEuro(min) : `От ${formatEuro(min)}`
}
/** "20%" from 2000 */
export const formatRate = (bp: number) => `${String(bp / 100).replace('.', ',')}%`
