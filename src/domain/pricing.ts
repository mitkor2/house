export type PriceRuleInput = {
  propertyType: 'apartment' | 'house'
  areaOverDm2: number | null
  areaUpToDm2: number | null
  netCents: number
}
export type Price = { netCents: number; vatRateBp: number; grossCents: number }

/** vatRateBp: 2000 = 20%. Rounds half up to the cent. */
export function grossFromNet(netCents: number, vatRateBp: number): number {
  return netCents + Math.floor((netCents * vatRateBp + 5000) / 10_000)
}

/** The price a person agreed, VAT included. The total stays exactly as typed; the net part is rounded. */
export function priceFromGross(grossCents: number, vatRateBp: number): Price {
  const d = 10_000 + vatRateBp
  return { netCents: Math.floor((grossCents * 10_000 * 2 + d) / (2 * d)), vatRateBp, grossCents }
}

/** Bounds: over < area <= upTo. Null when no rule matches ("По запитване"). */
export function quote(
  rules: PriceRuleInput[],
  propertyType: 'apartment' | 'house',
  areaDm2: number,
  vatRateBp: number,
): Price | null {
  const rule = rules.find(
    (r) =>
      r.propertyType === propertyType &&
      (r.areaOverDm2 === null || areaDm2 > r.areaOverDm2) &&
      (r.areaUpToDm2 === null || areaDm2 <= r.areaUpToDm2),
  )
  return rule ? { netCents: rule.netCents, vatRateBp, grossCents: grossFromNet(rule.netCents, vatRateBp) } : null
}
