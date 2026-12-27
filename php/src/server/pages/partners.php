<?php
namespace HC\server\pages\partners;
use HC\V;
use function HC\{db, site_link};

const SHOWN = 50;
const FIELDS = ['id', 'code', 'name', 'kind', 'contact', 'discountCents', 'active'];
/** Admin only: holds the partner's discount. */
function partnerList(): array {
  $counts = array_column(db()->raw('SELECT partner_id, COUNT(*) AS n FROM requests WHERE partner_id IS NOT NULL GROUP BY partner_id'), 'n', 'partner_id');
  return array_map(fn($p) => $p + ['requests' => (int) ($counts[$p['id']] ?? 0), 'link' => site_link('/?ref=' . rawurlencode($p['code']))],
    db()->select('partners', '1', [], FIELDS, 'ORDER BY active DESC, name COLLATE utf8mb4_unicode_ci, id'));
}
/** null when there is no such partner. `requests` holds the last SHOWN ones. */
function partnerDetail(string $id): ?array {
  $p = V::safe(V::uuid(), $id)[0] ? db()->get('partners', $id, FIELDS) : null;
  return $p ? $p + [
    'requests' => db()->select('requests', 'partner_id = ?', [$id], ['id', 'number', 'status', 'createdAt'], 'ORDER BY created_at DESC, id LIMIT ' . SHOWN),
    'total' => db()->count('requests', 'partner_id = ?', [$id]),
  ] : null;
}
