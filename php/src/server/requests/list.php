<?php
namespace HC\server\requests\list;
use HC\DB;
use function HC\{db, like};
use function HC\domain\phone\normalizePhone;
use function HC\domain\requests\phoneFragments;
use function HC\domain\time\sofiaDay;
use const HC\domain\requests\STATUSES;

const PAGE_SIZE = 25;
const BOARD_LIMIT = 15;
const FROM = 'requests q JOIN clients c ON c.id = q.client_id JOIN properties p ON p.id = q.property_id';
const NEWEST_FIRST = 'q.created_at DESC, q.id DESC';

/** [sql, params] over FROM. Every word must match somewhere, so „Иванов Младост“ narrows the list. */
function searchWhere(string $q): array {
  $text = \HC\js_trim($q);
  if ($text === '') return ['1', []];
  $words = []; $params = [];
  foreach (array_slice(preg_split('/[\s\p{Z}]+/u', $text), 0, 8) as $w) {
    $words[] = '(' . implode(' OR ', array_map(fn($c) => "LOWER($c) LIKE ?", ['q.number', 'c.name', 'p.address', 'p.district', 'p.city'])) . ')';
    array_push($params, ...array_fill(0, 5, like(mb_strtolower($w))));
  }
  $any = ['(' . implode(' AND ', $words) . ')'];
  if ($phone = normalizePhone($text)) { $any[] = 'c.phone = ?'; $params[] = $phone; }
  foreach (phoneFragments($text) ?? [] as $f) { $any[] = 'c.phone LIKE ?'; $params[] = like($f); }
  return ['(' . implode(' OR ', $any) . ')', $params];
}
/** @param array $f what filtersSchema of src/domain/request-filters.ts gives */
function filterWhere(array $f): array {
  [$sql, $params] = searchWhere($f['q'] ?? '');
  $and = [$sql];
  $add = function (string $s, mixed ...$p) use (&$and, &$params) { $and[] = $s; array_push($params, ...$p); };
  if (isset($f['status'])) $add('q.status = ?', $f['status']);
  if (isset($f['package'])) $f['package'] === 'none' ? $add('q.package_id IS NULL') : $add('q.package_id = ?', $f['package']);
  if (isset($f['partner'])) match ($f['partner']) { 'none' => $add('q.partner_id IS NULL'), 'any' => $add('q.partner_id IS NOT NULL'), default => $add('q.partner_id = ?', $f['partner']) };
  if (isset($f['region'])) $add('q.out_of_region = 1');
  if (isset($f['duplicate'])) $add('q.duplicate_of_id IS NOT NULL');
  if (isset($f['decision'])) $add('q.needs_decision = 1');
  if (isset($f['from'])) $add('q.created_at >= ?', sofiaDay($f['from'])['start']);
  if (isset($f['to'])) $add('q.created_at < ?', sofiaDay($f['to'])['end']);
  return [implode(' AND ', $and), $params];
}
/** Rows for lists and cards, in the order of the query. No internal money or notes. @param string $tail joins, WHERE, ORDER BY and LIMIT after FROM */
function requestRows(string $tail, array $params = []): array {
  $rows = db()->raw('SELECT q.id, q.number, q.status, q.created_at, q.call_at, q.no_answer_count, q.needs_decision, q.out_of_region, q.duplicate_of_id, q.gross_cents, q.asap, q.signing_deadline, q.call_time,
    c.name AS c_name, c.phone AS c_phone, p.type AS p_type, p.city AS p_city, p.district AS p_district, p.address AS p_address, p.area_dm2 AS p_area,
    (SELECT k.name FROM packages k WHERE k.id = q.package_id) AS package_name, (SELECT x.name FROM partners x WHERE x.id = q.partner_id) AS partner_name FROM ' . FROM . " $tail", $params);
  $visits = [];
  foreach (db()->raw("SELECT a.request_id, a.starts_at, u.name FROM appointments a JOIN users u ON u.id = a.engineer_id WHERE a.status = 'active' AND a.request_id IN (?)", [array_column($rows, 'id')]) as $a)
    $visits[$a['request_id']][] = ['startsAt' => \HC\date_utc($a['starts_at']), 'engineer' => ['name' => $a['name']]];
  $named = fn(?string $n) => $n === null ? null : ['name' => $n];
  return array_map(fn($r) => DB::typed('requests', array_slice($r, 0, 13)) + [
    'client' => ['name' => $r['c_name'], 'phone' => $r['c_phone']],
    'property' => ['type' => $r['p_type'], 'city' => $r['p_city'], 'district' => $r['p_district'], 'address' => $r['p_address'], 'areaDm2' => $r['p_area']],
    'package' => $named($r['package_name']), 'partner' => $named($r['partner_name']), 'appointments' => $visits[$r['id']] ?? [],
  ], $rows);
}
function countRequests(string $where, array $params): int { return (int) db()->raw('SELECT COUNT(*) AS n FROM ' . FROM . " WHERE $where", $params)[0]['n']; }

function listRequests(array $f): array {
  [$where, $params] = filterWhere($f);
  $total = countRequests($where, $params);
  $pages = max(1, (int) ceil($total / PAGE_SIZE));
  $page = min($f['page'] ?? 1, $pages);
  return ['rows' => requestRows("WHERE $where ORDER BY " . NEWEST_FIRST . ' LIMIT ' . PAGE_SIZE . ' OFFSET ' . ($page - 1) * PAGE_SIZE, $params), 'total' => $total, 'page' => $page, 'pages' => $pages];
}
/** One column per state, newest first; finished states only when asked for. */
function boardRequests(array $f): array {
  [$where, $params] = filterWhere($f);
  $counts = array_column(db()->raw('SELECT q.status, COUNT(*) AS n FROM ' . FROM . " WHERE $where GROUP BY q.status", $params), 'n', 'status');
  $statuses = isset($f['status']) ? [$f['status']] : array_values(array_diff(STATUSES, ['closed', 'cancelled']));
  return array_map(fn($s) => ['status' => $s, 'total' => $n = (int) ($counts[$s] ?? 0), 'rows' => $n ? requestRows("WHERE $where AND q.status = ? ORDER BY " . NEWEST_FIRST . ' LIMIT ' . BOARD_LIMIT, [...$params, $s]) : []], $statuses);
}
/** Ids only: the screen compares them with what it already knows, so nothing is missed between two polls. */
function recentRequestIds(): array { return array_column(db()->raw('SELECT id FROM requests ORDER BY created_at DESC, id DESC LIMIT 30'), 'id'); }
