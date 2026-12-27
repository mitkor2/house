<?php
namespace HC\server\requests\list;
use HC\DB;
use function HC\{db, like, now};
use function HC\domain\phone\normalizePhone;
use function HC\domain\request_filters\callOrder;
use function HC\domain\requests\phoneFragments;
use const HC\domain\request_filters\REQUEST_TABS;

const PAGE_SIZE = 25;
const OPEN_LIMIT = 200;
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
/** Rows for lists and cards, in the order of the query. No internal money and no internal note. @param string $tail joins, WHERE, ORDER BY and LIMIT after FROM */
function requestRows(string $tail, array $params = []): array {
  $rows = db()->raw('SELECT q.id, q.number, q.status, q.created_at, q.call_at, q.no_answer_count, q.needs_decision, q.out_of_region, q.duplicate_of_id, q.gross_cents, q.asap, q.signing_deadline, q.call_time, q.source, q.client_note,
    c.name AS c_name, c.phone AS c_phone, p.type AS p_type, p.city AS p_city, p.district AS p_district, p.address AS p_address, p.area_dm2 AS p_area,
    (SELECT k.name FROM packages k WHERE k.id = q.package_id) AS package_name FROM ' . FROM . " $tail", $params);
  $visits = [];
  foreach (db()->raw("SELECT a.request_id, a.starts_at, u.name FROM appointments a JOIN users u ON u.id = a.engineer_id WHERE a.status = 'active' AND a.request_id IN (?)", [array_column($rows, 'id')]) as $a)
    $visits[$a['request_id']][] = ['startsAt' => \HC\date_utc($a['starts_at']), 'engineer' => ['name' => $a['name']]];
  $named = fn(?string $n) => $n === null ? null : ['name' => $n];
  return array_map(fn($r) => DB::typed('requests', array_slice($r, 0, 15)) + [
    'client' => ['name' => $r['c_name'], 'phone' => $r['c_phone']],
    'property' => ['type' => $r['p_type'], 'city' => $r['p_city'], 'district' => $r['p_district'], 'address' => $r['p_address'], 'areaDm2' => $r['p_area']],
    'package' => $named($r['package_name']), 'appointments' => $visits[$r['id']] ?? [],
  ], $rows);
}
function countRequests(string $where, array $params): int { return (int) db()->raw('SELECT COUNT(*) AS n FROM ' . FROM . " WHERE $where", $params)[0]['n']; }

/** „За обаждане“ and „Насрочени“ are worked through by time, so they come whole; „Всички“ and a search come in pages. */
function listRequests(array $f, ?\DateTimeInterface $now = null): array {
  $statuses = REQUEST_TABS[$f['tab']]['statuses'];
  [$where, $params] = $statuses ? ['q.status IN (?)', [$statuses]] : searchWhere($f['q']);
  $total = countRequests($where, $params);
  if ($statuses) {
    $rows = requestRows("WHERE $where ORDER BY " . NEWEST_FIRST . ' LIMIT ' . OPEN_LIMIT, $params);
    $start = fn(array $r) => $r['appointments'][0]['startsAt'] ?? null;
    if ($f['tab'] === 'call') $rows = callOrder($rows, $now ?? now());
    else usort($rows, fn($a, $b) => $start($a) <=> $start($b));
    return ['rows' => $rows, 'total' => $total, 'page' => 1, 'pages' => 1];
  }
  $pages = max(1, (int) ceil($total / PAGE_SIZE));
  $page = min($f['page'] ?? 1, $pages);
  return ['rows' => requestRows("WHERE $where ORDER BY " . NEWEST_FIRST . ' LIMIT ' . PAGE_SIZE . ' OFFSET ' . ($page - 1) * PAGE_SIZE, $params), 'total' => $total, 'page' => $page, 'pages' => $pages];
}
/** How many wait in each working list. */
function requestCounts(): array {
  $count = fn(string $tab) => db()->count('requests', 'status IN (?)', [REQUEST_TABS[$tab]['statuses']]);
  return ['call' => $count('call'), 'visits' => $count('visits')];
}
/** Ids only: the screen compares them with what it already knows, so nothing is missed between two polls. */
function recentRequestIds(): array { return array_column(db()->raw('SELECT id FROM requests ORDER BY created_at DESC, id DESC LIMIT 30'), 'id'); }
