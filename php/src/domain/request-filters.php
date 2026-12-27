<?php
namespace HC\domain\request_filters;
use HC\V;
use const HC\domain\requests\STATUSES;

/** Query string of /admin/requests. Anything malformed is ignored rather than refused; what is not set is left out. */
function parseFilters(array $query): array {
  static $optional;
  $optional ??= [
    'status' => V::enum(STATUSES),
    'package' => V::union(V::uuid(), V::literal('none')),
    'partner' => V::union(V::uuid(), V::enum(['any', 'none'])),
    'region' => V::literal('1'), 'duplicate' => V::literal('1'), 'decision' => V::literal('1'), 'from' => V::date(), 'to' => V::date(),
  ];
  $f = ['q' => pick($query, 'q', V::str()->trim()->max(100)) ?? '', 'view' => pick($query, 'view', V::enum(['table', 'board'])) ?? 'table', 'page' => pageNumber($query, 100_000)];
  foreach ($optional as $k => $s) if (($v = pick($query, $k, $s)) !== null) $f[$k] = $v;
  return $f;
}
/** One value of a query string, or null when it is missing, empty or malformed. */
function pick(array $query, string $key, V $schema): mixed {
  $v = $query[$key] ?? '';
  return $v === '' ? null : ((fn($r) => $r[0] ? $r[1] : null)(V::safe($schema, $v)));
}
function pageNumber(array $query, int $max): int { $v = pick($query, 'page', V::re('/^\d{1,6}$/D')); return $v !== null && $v >= 1 && $v <= $max ? (int) $v : 1; }
