<?php
namespace HC\server\pages\settings;
use HC\V;
use function HC\{db, now};
use function HC\domain\checklist\edit\{approvals, groups};
use function HC\domain\checklist\schema\parseChecklist;
use function HC\server\config\checklist\currentChecklist;

/** What the settings screens show. Every caller is an admin. */
function isId(string $id): bool { return V::safe(V::uuid(), $id)[0]; }
function undecided(?array $version): array {
  $c = $version ? parseChecklist($version['content']) : null;
  return [
    'waiting' => $c ? count(array_filter(approvals($c), fn($a) => !$a['approved'])) : 0,
    'rules' => $c ? count(array_filter($c['rules'], fn($r) => !$r['confirmed'])) : 0,
  ];
}

function openQuestions(): array {
  return undecided(currentChecklist()) + [
    'unpriced' => array_column(db()->select('packages', 'active = 1 AND NOT EXISTS (SELECT 1 FROM price_rules r WHERE r.package_id = packages.id)', [], ['name'], 'ORDER BY sort_order'), 'name'),
    'engineers' => db()->count('users', "active = 1 AND id IN (SELECT user_id FROM roles WHERE role = 'engineer')"),
  ];
}
function checklistVersions(): array {
  $counts = array_column(db()->raw('SELECT checklist_version_id AS id, COUNT(*) AS n FROM inspections GROUP BY checklist_version_id'), 'n', 'id');
  return ['versions' => array_map(fn($v) => $v + ['inspections' => (int) ($counts[$v['id']] ?? 0)], db()->select('checklist_versions', '1', [], ['id', 'version', 'label', 'publishedAt', 'createdAt'], 'ORDER BY version DESC'))]
    + undecided(currentChecklist());
}
function checklistVersion(string $id): ?array { return isId($id) ? db()->get('checklist_versions', $id, ['id', 'version', 'label', 'publishedAt', 'content']) : null; }

function packagesWithPrices(): array {
  $rules = db()->select('price_rules', '1', [], ['packageId', 'propertyType', 'areaOverDm2', 'areaUpToDm2', 'netCents'], 'ORDER BY property_type, area_over_dm2');
  return array_map(
    fn($p) => $p + ['priceRules' => array_values(array_map(fn($r) => array_diff_key($r, ['packageId' => 1]), array_filter($rules, fn($r) => $r['packageId'] === $p['id'])))],
    db()->select('packages', '1', [], ['id', 'name', 'audience', 'durationLabel', 'durationMin', 'includes', 'featured', 'active'], 'ORDER BY sort_order'));
}

/** `targets`: what a recommendation can be offered for, [key, words]. */
function recommendationLibrary(): array {
  $version = currentChecklist();
  $c = $version ? parseChecklist($version['content']) : null;
  $targets = $c ? array_map(fn($r) => [$r['key'], "Правило: {$r['text']}"], $c['rules']) : [];
  foreach ($c ? groups($c) : [] as $g)
    foreach ($g['items'] as $i) if ($i['type'] === 'check' || $i['type'] === 'condition') $targets[] = [$i['key'], "{$g['title']}: {$i['label']}"];
  return ['rows' => db()->select('recommendation_templates', '1', [], '*', 'ORDER BY active DESC, title COLLATE utf8mb4_unicode_ci, id'), 'targets' => $targets];
}

function rolesOf(array $userIds): array {
  $out = [];
  foreach (db()->select('roles', 'user_id IN (?)', [$userIds], '*', 'ORDER BY role') as $r) $out[$r['userId']][] = $r['role'];
  return $out;
}
function peopleList(): array {
  $rows = db()->select('users', '1', [], ['id', 'name', 'email', 'active'], 'ORDER BY active DESC, name COLLATE utf8mb4_unicode_ci, id');
  $roles = rolesOf(array_column($rows, 'id'));
  return array_map(fn($p) => $p + ['roles' => $roles[$p['id']] ?? []], $rows);
}
/** `visits`: confirmed ones still to come. */
function personDetail(string $id): ?array {
  $p = isId($id) ? db()->get('users', $id, ['id', 'name', 'email', 'phone', 'active', 'feeCents', 'totpEnabledAt']) : null;
  if (!$p) return null;
  $second = $p['totpEnabledAt'] !== null;
  unset($p['totpEnabledAt']);
  return $p + ['roles' => rolesOf([$p['id']])[$p['id']] ?? [], 'secondFactor' => $second, 'visits' => db()->count('appointments', "engineer_id = ? AND status = 'active' AND starts_at > ?", [$p['id'], now()])];
}

/** The keys of ENTITY_LABEL in src/app/admin/settings/audit/labels.ts (tests/php/labels.test.ts compares them). */
const AUDIT_ENTITIES = ['request', 'user', 'setting', 'package', 'checklist_version', 'recommendation', 'inspection', 'report', 'report_link', 'appointment', 'client', 'partner', 'finding', 'photo'];
/** Newest first, `size` rows. `older` tells whether there are more. @param array $o {before: ?string, entity: string, size: int} */
function auditRows(array $o): array {
  [$where, $params] = ['1', []];
  if ($o['before'] ?? null) { $where .= ' AND id < ?'; $params[] = (int) $o['before']; }
  if ($o['entity']) { $where .= ' AND entity = ?'; $params[] = $o['entity']; }
  $rows = db()->select('audit_log', $where, $params, '*', 'ORDER BY id DESC LIMIT ' . ($o['size'] + 1));
  $page = array_slice($rows, 0, $o['size']);
  $ids = fn(array $list) => array_values(array_unique(array_filter($list)));
  $actors = array_column(db()->select('users', 'id IN (?)', [$ids(array_column($page, 'actorId'))], ['id', 'name']), 'name', 'id');
  $numbers = array_column(db()->select('requests', 'id IN (?)', [$ids(array_column(array_filter($page, fn($r) => $r['entity'] === 'request'), 'entityId'))], ['id', 'number']), 'number', 'id');
  return [
    'older' => count($rows) > $o['size'],
    'rows' => array_map(fn($r) => [
      'id' => (string) $r['id'], 'createdAt' => $r['createdAt'], 'action' => $r['action'], 'entity' => $r['entity'], 'entityId' => $r['entityId'], 'details' => $r['details'],
      'actor' => $r['actorId'] ? $actors[$r['actorId']] ?? 'Изтрит профил' : 'Системата', 'number' => $numbers[$r['entityId'] ?? ''] ?? null,
    ], $page),
  ];
}
