<?php
namespace HC\domain\units;

/** Parses a decimal typed with comma or dot into an integer scaled by 10^decimals. No float maths. */
function parseScaled(string $input, int $decimals): ?int {
  if (!preg_match('/^(\d{1,7})(?:[.,](\d*))?$/D', preg_replace('/[\s\p{Z}]/u', '', $input), $m)) return null;
  $frac = $m[2] ?? '';
  $base = (int) ($m[1] . str_pad(substr($frac, 0, $decimals), $decimals, '0'));
  return strlen($frac) > $decimals && (int) $frac[$decimals] >= 5 ? $base + 1 : $base;
}
/** 2510 (decimals 3, show 2) -> "2,51". Shows extra digits only when they are not zero. */
function formatScaled(int $value, int $decimals, int $minShown = 0): string {
  $s = str_pad((string) abs($value), $decimals + 1, '0', STR_PAD_LEFT);
  $int = substr($s, 0, strlen($s) - $decimals) ?: '0';
  $frac = $decimals ? substr($s, -$decimals) : '';
  while (strlen($frac) > $minShown && str_ends_with($frac, '0')) $frac = substr($frac, 0, -1);
  return ($value < 0 ? '−' : '') . $int . ($frac !== '' ? ",$frac" : '');
}
function parseMetres(string $s): ?int { return parseScaled($s, 3); }
function parseCentimetres(string $s): ?int { return parseScaled($s, 1); }
function parseArea(string $s): ?int { return parseScaled($s, 2); }
function formatMetres(int $mm): string { return formatScaled($mm, 3, 2) . ' м'; }
function formatCentimetres(int $mm): string { return formatScaled($mm, 1) . ' см'; }
function formatArea(int $dm2): string { return formatScaled($dm2, 2) . ' кв.м'; }
/** 18000 -> "180 €", 18050 -> "180,50 €" */
function formatEuro(int $cents): string { return ($cents % 100 === 0 ? formatScaled(intdiv($cents, 100), 0) : formatScaled($cents, 2, 2)) . ' €'; }
