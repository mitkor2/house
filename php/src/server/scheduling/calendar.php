<?php
namespace HC\server\scheduling\calendar;
use HC\DB;
use function HC\db;
use function HC\server\messaging\notify\visitAddress;

/** Active visits in a period and the engineers to show: the active ones plus anybody who still has a visit. */
function calendar(\DateTimeInterface $from, \DateTimeInterface $to, ?string $engineerId = null): array {
  $rows = db()->raw("SELECT a.id, a.request_id, a.engineer_id, a.starts_at, a.ends_at, a.blocked_until, q.number, q.status AS request_status, c.name AS client, k.name AS package_name, p.address, p.district, p.city
    FROM appointments a JOIN requests q ON q.id = a.request_id JOIN clients c ON c.id = q.client_id JOIN properties p ON p.id = q.property_id LEFT JOIN packages k ON k.id = q.package_id
    WHERE a.status = 'active' AND a.starts_at >= ? AND a.starts_at < ? AND (? IS NULL OR a.engineer_id = ?) ORDER BY a.starts_at", [$from, $to, $engineerId, $engineerId]);
  $visits = array_map(function ($r) {
    $a = DB::typed('appointments', $r);
    return ['id' => $a['id'], 'requestId' => $a['requestId'], 'engineerId' => $a['engineerId'], 'startsAt' => $a['startsAt'], 'endsAt' => $a['endsAt'], 'blockedUntil' => $a['blockedUntil'],
      'number' => $r['number'], 'status' => $r['request_status'], 'client' => $r['client'], 'address' => visitAddress($r), 'packageName' => $r['package_name']];
  }, $rows);
  $all = db()->select('users', "(active = 1 AND EXISTS (SELECT 1 FROM roles r WHERE r.user_id = users.id AND r.role = 'engineer')) OR id IN (?)", [array_column($visits, 'engineerId')], ['id', 'name'], 'ORDER BY name COLLATE utf8mb4_unicode_ci');
  return ['visits' => $visits, 'engineers' => $all, 'shown' => $engineerId ? array_values(array_filter($all, fn($e) => $e['id'] === $engineerId)) : $all];
}
