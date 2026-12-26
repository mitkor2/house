/** All physical values are integers: lengths in mm, areas in dm2 (1/100 m2), money in euro cents. */

/** Parses a decimal typed with comma or dot into an integer scaled by 10^decimals. No float maths. */
export function parseScaled(input: string, decimals: number): number | null {
  const m = /^(\d{1,7})(?:[.,](\d*))?$/.exec(input.trim().replace(/\s/g, ''))
  if (!m) return null
  const frac = m[2] ?? ''
  const kept = frac.slice(0, decimals).padEnd(decimals, '0')
  const base = Number(m[1]! + kept)
  return frac.length > decimals && Number(frac[decimals]) >= 5 ? base + 1 : base
}

/** 2510 (decimals 3, show 2) -> "2,51". Shows extra digits only when they are not zero. */
export function formatScaled(value: number, decimals: number, minShown = 0): string {
  const neg = value < 0
  const s = String(Math.abs(value)).padStart(decimals + 1, '0')
  const int = s.slice(0, s.length - decimals) || '0'
  let frac = decimals ? s.slice(s.length - decimals) : ''
  while (frac.length > minShown && frac.endsWith('0')) frac = frac.slice(0, -1)
  return `${neg ? '−' : ''}${int}${frac ? `,${frac}` : ''}`
}

export const parseMetres = (s: string) => parseScaled(s, 3)
export const parseCentimetres = (s: string) => parseScaled(s, 1)
export const parseArea = (s: string) => parseScaled(s, 2)
export const formatMetres = (mm: number) => `${formatScaled(mm, 3, 2)} м`
export const formatCentimetres = (mm: number) => `${formatScaled(mm, 1)} см`
export const formatArea = (dm2: number) => `${formatScaled(dm2, 2)} кв.м`

/** 18000 -> "180 €", 18050 -> "180,50 €" */
export function formatEuro(cents: number): string {
  return `${cents % 100 === 0 ? formatScaled(cents / 100, 0) : formatScaled(cents, 2, 2)} €`
}
