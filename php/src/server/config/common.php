<?php
namespace HC\server\config\common;
use HC\V;
use function HC\{js_trim, json_enc};
use function HC\domain\units\parseScaled;
use const HC\domain\wording\FORBIDDEN;

/** Text that may reach a client. */
function publicText(int $max, int $min = 0): V {
  $s = V::str()->trim()->min($min, 'Попълнете полето.')->max($max, "Най-много $max знака.");
  foreach (FORBIDDEN as $w) $s = $s->refine(fn($x) => !str_contains(mb_strtolower($x), $w), "Думата „{$w}“ не се използва.");
  return $s;
}
/** One value per line. */
function lines(?string $s): array { return array_values(array_filter(array_map(js_trim(...), explode("\n", $s ?? '')), fn($x) => $x !== '')); }
function intField(int $min, int $max): V {
  return V::str()->trim()->match('/^\d+$/D', 'Напишете цяло число.')->map(fn($s) => (int) $s)->min($min, "Най-малко $min.")->max($max, "Най-много $max.");
}
/** "150,50" -> 15050; '' -> null */
function euroOrNull(): V {
  return V::str()->trim()->refine(fn($s) => $s === '' || parseScaled($s, 2) !== null, 'Напишете сума, например 150 или 150,50.')->map(fn($s) => $s === '' ? null : parseScaled($s, 2));
}
/** z.email() after trim(); '' is refused too. */
function emailField(string $message, bool $orEmpty = false): V {
  return V::str()->trim()->refine(fn($s) => ($orEmpty && $s === '') || V::safe(V::email(), $s)[0], $message);
}
/** Names of the fields that differ, for the audit log: never the values. */
function changedFields(array $before, array $after): array {
  return array_values(array_filter(array_keys($after), fn($k) => json_enc($before[$k] ?? null) !== json_enc($after[$k] ?? null)));
}
