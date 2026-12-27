<?php
namespace HC\server\pages\clients;
use HC\V;
use function HC\{date_utc, db, like};
use function HC\domain\phone\normalizePhone;

const CLIENTS_PER_PAGE = 50;
/** One page of clients by name, phone or e-mail, newest first. @param array $a {q, page, erased} */
function clientList(array $a): array {
  ['q' => $q, 'page' => $page, 'erased' => $erased] = $a;
  [$where, $params] = [$erased ? '1' : 'anonymized_at IS NULL', []];
  if ($q !== '') {
    // "0877 190" typed from memory: compare digits, with the leading 0 replaced by the country code.
    $digits = preg_replace(['/\D/', '/^0+/'], '', $q);
    $or = ['LOWER(name) LIKE ?', 'LOWER(email) LIKE ?'];
    $params = [like(mb_strtolower($q)), like(mb_strtolower($q))];
    if ($phone = normalizePhone($q)) { $or[] = 'phone = ?'; $params[] = $phone; }
    elseif (strlen($digits) >= 3 && !preg_match('/\p{L}/u', $q)) { $or[] = 'phone LIKE ?'; $params[] = like($digits); }
    $where .= ' AND (' . implode(' OR ', $or) . ')';
  }
  $rows = db()->select('clients', $where, $params, ['id', 'name', 'phone', 'email', 'anonymizedAt', 'createdAt'], 'ORDER BY created_at DESC, id DESC LIMIT ' . CLIENTS_PER_PAGE . ' OFFSET ' . ($page - 1) * CLIENTS_PER_PAGE);
  $requests = array_column(db()->raw('SELECT client_id, COUNT(*) AS n, MAX(created_at) AS last FROM requests WHERE client_id IN (?) GROUP BY client_id', [array_column($rows, 'id')]), null, 'client_id');
  return ['total' => db()->count('clients', $where, $params), 'clients' => array_map(function ($c) use ($requests) {
    $r = $requests[$c['id']] ?? null;
    return $c + ['_count' => ['requests' => (int) ($r['n'] ?? 0)], 'requests' => $r ? [['createdAt' => date_utc($r['last'])]] : []];
  }, $rows)];
}
/** One client with all requests; null for an unknown id. */
function clientDetail(string $id): ?array {
  $c = V::safe(V::uuid(), $id)[0] ? db()->get('clients', $id, ['id', 'name', 'phone', 'email', 'createdAt', 'anonymizedAt']) : null;
  return $c ? $c + ['requests' => array_map(fn($r) => array_diff_key($r, ['packageId' => 1, 'propertyId' => 1]) + [
    'package' => db()->get('packages', $r['packageId'], ['name']), 'property' => db()->get('properties', $r['propertyId'], ['type', 'city', 'district', 'address', 'areaDm2']),
    'appointments' => array_map(fn($a) => ['startsAt' => $a['startsAt'], 'engineer' => db()->get('users', $a['engineerId'], ['name'])], db()->select('appointments', "request_id = ? AND status = 'active'", [$r['id']], ['startsAt', 'engineerId'])),
  ], db()->select('requests', 'client_id = ?', [$id], ['id', 'number', 'status', 'createdAt', 'grossCents', 'contactRole', 'packageId', 'propertyId'], 'ORDER BY created_at DESC'))] : null;
}
