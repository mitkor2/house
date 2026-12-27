<?php
namespace HC\domain\pricing;

/** vatRateBp: 2000 = 20%. Rounds half up to the cent. */
function grossFromNet(int $netCents, int $vatRateBp): int { return $netCents + (int) floor(($netCents * $vatRateBp + 5000) / 10000); }
/** The price a person agreed, VAT included. The total stays exactly as typed; the net part is rounded. */
function priceFromGross(int $grossCents, int $vatRateBp): array {
  $d = 10000 + $vatRateBp;
  return ['netCents' => intdiv($grossCents * 10000 * 2 + $d, 2 * $d), 'vatRateBp' => $vatRateBp, 'grossCents' => $grossCents];
}
/** Bounds: over < area <= upTo. Null when no rule matches ("По запитване"). @return ?array{netCents:int,vatRateBp:int,grossCents:int} */
function quote(array $rules, string $propertyType, int $areaDm2, int $vatRateBp): ?array {
  foreach ($rules as $r)
    if ($r['propertyType'] === $propertyType && ($r['areaOverDm2'] === null || $areaDm2 > $r['areaOverDm2']) && ($r['areaUpToDm2'] === null || $areaDm2 <= $r['areaUpToDm2']))
      return ['netCents' => $r['netCents'], 'vatRateBp' => $vatRateBp, 'grossCents' => grossFromNet($r['netCents'], $vatRateBp)];
  return null;
}
