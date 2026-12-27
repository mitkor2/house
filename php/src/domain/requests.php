<?php
namespace HC\domain\requests;
use HC\V;
use function HC\js_trim;
use const HC\domain\labels\DAY_PART_LABEL;

const STATUSES = ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled'];
/** Everything that can still be cancelled, i.e. not approved yet. */
const BEFORE_APPROVAL = ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned'];
/** The visit has no confirmed hour yet: the phase in which unanswered calls are counted. */
const TO_CALL = ['new', 'calling', 'no_answer'];
/** The inspection has not started, so package and price may still change. */
const BEFORE_VISIT = [...TO_CALL, 'scheduled'];
/** This many unanswered calls mark the request: call another time or cancel it. */
const NO_ANSWER_LIMIT = 3;

/** Reads requests.preferred_slots; unknown shapes give an empty list instead of a crash. */
function parseSlots(mixed $json): array {
  static $s;
  $s ??= V::arr(V::obj(['date' => V::date(), 'part' => V::enum(['morning', 'noon', 'afternoon'])]));
  [$ok, $v] = V::safe($s, $json);
  return $ok ? $v : [];
}
function slotLabel(array $s): string { return implode('.', array_reverse(explode('-', $s['date']))) . ', ' . mb_strtolower(DAY_PART_LABEL[$s['part']]); }

/**
 * What a typed phone fragment could look like inside a stored +359… number; null when the text is not phone-like.
 * "0877 19", "877-19", "+359 877 19" and "0035987719" all find the same number.
 */
function phoneFragments(string $q): ?array {
  if (!preg_match('/^\+?[\d\s\p{Z}\-.\/()]+$/Du', js_trim($q))) return null;
  $digits = preg_replace('/\D/', '', $q);
  if (strlen($digits) < 3) return null;
  $local = preg_replace('/^(?:00359|359)?0?/', '', $digits);
  return array_values(array_filter(array_unique([$digits, $local], SORT_STRING), fn($d) => strlen($d) >= 3));
}
