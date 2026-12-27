<?php
namespace HC;
use function HC\server\auth\session\requirePage;
use function HC\server\config\checklist\currentChecklist;
use function HC\server\pages\settings\{auditRows, checklistVersion, checklistVersions, openQuestions, packagesWithPrices, peopleList, personDetail, recommendationLibrary};
use function HC\server\settings\getSetting;

/** Every settings screen: admin only. $data returns what the page asks for besides the person. */
$admin = fn(callable $data) => function (array $params, array $query) use ($data) { $user = requirePage('admin'); return ['auth/session.requirePage' => $user] + $data($params, $query); };
$settings = function (string ...$keys): array { $o = []; foreach ($keys as $k) $o["settings.getSetting($k)"] = getSetting($k); return $o; };
$base = '/admin/settings';
return [
  $base => $admin(fn() => ['pages/settings.openQuestions' => openQuestions()] + $settings('company', 'teamEmail', 'retentionMonths')),
  "$base/prices" => $admin(fn() => ['pages/settings.packagesWithPrices' => packagesWithPrices()] + $settings('vatRateBp')),
  "$base/work" => $admin(fn() => $settings('workingHours', 'travelMinutes', 'regions')),
  "$base/people" => $admin(fn() => ['pages/settings.peopleList' => peopleList()]),
  "$base/people/[id]" => $admin(fn($p) => ['pages/settings.personDetail' => personDetail($p['id']) ?? throw new PageNotFound]),
  "$base/checklist" => $admin(fn() => ['pages/settings.checklistVersions' => checklistVersions()]),
  "$base/checklist/[id]" => $admin(function ($p, $q) {
    $v = checklistVersion($p['id']) ?? throw new PageNotFound;
    // The published version is needed only to show what publishing changes.
    $base = !$v['publishedAt'] && ($q['tab'] ?? '') === 'publish' ? currentChecklist() : null;
    return ['pages/settings.checklistVersion' => $v, 'config/checklist.currentChecklist' => $base ? ['id' => $base['id'], 'content' => $base['content']] : null];
  }),
  "$base/recommendations" => $admin(fn() => ['pages/settings.recommendationLibrary' => recommendationLibrary()]),
  "$base/messages" => $admin(fn() => $settings('messageTemplates')),
  "$base/company" => $admin(fn() => $settings('company', 'contactPhone', 'teamEmail', 'reportScopeText', 'reportLinkDays', 'retentionMonths')),
  "$base/audit" => $admin(function ($_, $q) {
    $before = is_string($q['before'] ?? null) && preg_match('/^\d{1,18}$/D', $q['before']) ? $q['before'] : null;
    $entity = is_string($q['entity'] ?? null) && in_array($q['entity'], server\pages\settings\AUDIT_ENTITIES, true) ? $q['entity'] : '';
    return ['pages/settings.auditRows' => auditRows(['before' => $before, 'entity' => $entity, 'size' => 50])];
  }),
];
