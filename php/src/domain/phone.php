<?php
namespace HC\domain\phone;

/** Normalises Bulgarian and international numbers to E.164; null when it cannot be a phone number. */
function normalizePhone(string $input): ?string {
  $s = preg_replace('/[\s\p{Z}\-.\/()]/u', '', $input);
  if (str_starts_with($s, '00')) $s = '+' . substr($s, 2);
  if (preg_match('/^0[1-9]\d{6,8}$/D', $s)) $s = '+359' . substr($s, 1);
  elseif (preg_match('/^359\d{7,9}$/D', $s)) $s = "+$s";
  $s = preg_replace('/^\+3590/', '+359', $s); // "+359 0877..." is a common typo
  if (str_starts_with($s, '+359')) return preg_match('/^\+359[1-9]\d{6,8}$/D', $s) ? $s : null;
  return preg_match('/^\+[1-9]\d{7,14}$/D', $s) ? $s : null;
}
/** +359877190023 -> 0877 190 023 */
function formatPhone(string $e164): string { return preg_replace('/^\+359(\d{3})(\d{3})(\d{3})$/D', '0$1 $2 $3', $e164); }
