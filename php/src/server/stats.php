<?php
namespace HC\server\stats;
use function HC\{db, forbidden, js_trim, ms};

/** Minutes; null when there is nothing to measure. @param int[] $ms */
function spread(array $ms): ?array {
  if (!$ms) return null;
  sort($ms);
  $n = count($ms);
  $median = $n % 2 ? $ms[$n >> 1] : ($ms[($n >> 1) - 1] + $ms[$n >> 1]) / 2;
  $min = fn(int|float $v) => (int) floor($v / 60_000 + 0.5);
  return ['count' => $n, 'medianMin' => $min($median), 'averageMin' => $min(array_sum($ms) / $n)];
}

/** All figures follow the requests SUBMITTED in [from, to), so counts, conversion and money describe the same set. */
function stats(\DateTimeInterface $from, \DateTimeInterface $to): array {
  $first = fn(string $s) => "(SELECT MIN(e.created_at) FROM request_events e WHERE e.request_id = q.id AND e.to_status = '$s')";
  $rows = db()->raw("SELECT q.created_at, q.status, q.source, p.name AS partner, (SELECT MIN(c.created_at) FROM call_attempts c WHERE c.request_id = q.id) AS called_at,
    {$first('scheduled')} AS scheduled_at, {$first('in_progress')} AS visit_at, {$first('sent')} AS sent_at FROM requests q LEFT JOIN partners p ON p.id = q.partner_id WHERE q.created_at >= ? AND q.created_at < ? ORDER BY q.created_at", [$from, $to]);
  $rows = array_map(function ($r) { foreach ($r as $k => $v) if (str_ends_with($k, '_at') && $v !== null) $r[$k] = \HC\date_utc($v); return $r; }, $rows);
  $sources = [];
  foreach ($rows as $r) {
    $label = $r['partner'] !== null ? "Партньор: {$r['partner']}" : ($r['source'] === 'site' ? 'Сайт' : ($r['source'] === 'phone' ? 'Обаждане' : (js_trim($r['source'] ?? '') ?: 'Директно или непосочено')));
    $sources[$label] ??= ['label' => $label, 'requests' => 0, 'visits' => 0];
    $sources[$label]['requests']++;
    if ($r['visit_at']) $sources[$label]['visits']++;
  }
  $bg = new \Collator('bg');
  usort($sources, fn($a, $b) => $b['requests'] <=> $a['requests'] ?: $bg->compare($a['label'], $b['label']));
  $n = fn(callable $f) => count(array_filter($rows, $f));
  $between = fn(string $a, string $b) => array_values(array_map(fn($r) => ms($r[$b]) - ms($r[$a]), array_filter($rows, fn($r) => $r[$a] && $r[$b])));
  return [
    'requests' => count($rows), 'scheduled' => $n(fn($r) => $r['scheduled_at']), 'visits' => $n(fn($r) => $r['visit_at']), 'reports' => $n(fn($r) => $r['sent_at']),
    'cancelled' => $n(fn($r) => $r['status'] === 'cancelled'), 'notCalled' => $n(fn($r) => !$r['called_at'] && $r['status'] !== 'cancelled'),
    'firstCall' => spread($between('created_at', 'called_at')), 'toReport' => spread($between('visit_at', 'sent_at')),
    'sources' => $sources, 'createdAt' => array_column($rows, 'created_at'),
  ];
}

/** INTERNAL money, admin only. Counts requests whose visit took place and that were not cancelled. */
function moneyStats(\DateTimeInterface $from, \DateTimeInterface $to, array $actor): array {
  if (!in_array('admin', $actor['roles'], true)) throw forbidden();
  $rows = db()->raw("SELECT q.net_cents, q.gross_cents, q.engineer_fee_cents, q.partner_discount_cents, u.id AS engineer_id, u.name AS engineer FROM requests q
    LEFT JOIN inspections i ON i.request_id = q.id LEFT JOIN appointments a ON a.request_id = q.id AND a.status = 'active' LEFT JOIN users u ON u.id = COALESCE(i.engineer_id, a.engineer_id)
    WHERE q.created_at >= ? AND q.created_at < ? AND q.status <> 'cancelled' AND EXISTS (SELECT 1 FROM request_events e WHERE e.request_id = q.id AND e.to_status = 'in_progress')", [$from, $to]);
  $sum = fn(string $c) => array_sum(array_column($rows, $c));
  $none = fn(string $c) => count(array_filter($rows, fn($r) => $r[$c] === null));
  $engineers = [];
  foreach ($rows as $r) {
    if (!$id = $r['engineer_id']) continue;
    $engineers[$id] ??= ['name' => $r['engineer'], 'visits' => 0, 'feeCents' => 0, 'withoutFee' => 0];
    $engineers[$id]['visits']++;
    $engineers[$id]['feeCents'] += $r['engineer_fee_cents'] ?? 0;
    if ($r['engineer_fee_cents'] === null) $engineers[$id]['withoutFee']++;
  }
  usort($engineers, fn($a, $b) => $b['visits'] <=> $a['visits']);
  [$net, $fee, $discount] = [$sum('net_cents'), $sum('engineer_fee_cents'), $sum('partner_discount_cents')];
  return ['visits' => count($rows), 'netCents' => $net, 'grossCents' => $sum('gross_cents'), 'feeCents' => $fee, 'discountCents' => $discount, 'withoutPrice' => $none('net_cents'), 'withoutFee' => $none('engineer_fee_cents'),
    'remainderCents' => $net - $fee - $discount, 'engineers' => $engineers];
}
