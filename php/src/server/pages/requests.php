<?php
namespace HC\server\pages\requests;
use function HC\db;

/** Choices in the filters of /admin/requests, switched off ones included. */
function requestFilterLists(): array {
  return ['packages' => db()->select('packages', '1', [], ['id', 'name'], 'ORDER BY sort_order'), 'partners' => db()->select('partners', '1', [], ['id', 'name'], 'ORDER BY name COLLATE utf8mb4_unicode_ci')];
}
