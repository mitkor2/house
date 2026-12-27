<?php
namespace HC\domain\request_filters;
use HC\V;

/** The three lists of /admin/requests. „Всички“ has every state, newest first. */
const REQUEST_TABS = [
  'call' => ['label' => 'За обаждане', 'statuses' => ['new', 'calling', 'no_answer']],
  'visits' => ['label' => 'Насрочени', 'statuses' => ['scheduled', 'in_progress']],
  'all' => ['label' => 'Всички', 'statuses' => null],
];
/** Query string of /admin/requests. Anything malformed is ignored rather than refused. A search looks everywhere. */
function parseFilters(array $query): array {
  $q = pick($query, 'q', V::str()->trim()->max(100)) ?? '';
  return ['q' => $q, 'tab' => $q !== '' ? 'all' : pick($query, 'tab', V::enum(array_keys(REQUEST_TABS))) ?? 'call', 'page' => pageNumber($query, 100_000)];
}
/** Calls to make: promised hours that have come, then the rest with the newest first, then promises for later. */
function callOrder(array $rows, \DateTimeInterface $now): array {
  $group = fn(array $r) => !$r['callAt'] ? 1 : ($r['callAt'] <= $now ? 0 : 2);
  usort($rows, fn($a, $b) => $group($a) <=> $group($b) ?: ($a['callAt'] && $b['callAt'] ? $a['callAt'] <=> $b['callAt'] : $b['createdAt'] <=> $a['createdAt']));
  return $rows;
}
/** One value of a query string, or null when it is missing, empty or malformed. */
function pick(array $query, string $key, V $schema): mixed {
  $v = $query[$key] ?? '';
  return $v === '' ? null : ((fn($r) => $r[0] ? $r[1] : null)(V::safe($schema, $v)));
}
function pageNumber(array $query, int $max): int { $v = pick($query, 'page', V::re('/^\d{1,6}$/D')); return $v !== null && $v >= 1 && $v <= $max ? (int) $v : 1; }
