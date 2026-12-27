<?php
namespace HC\server\site\data;
use function HC\db;
use function HC\domain\pricing\grossFromNet;
use function HC\server\settings\getSetting;

/** What the public site may know about a package: final prices only. */
function publicPackages(): array {
  $vat = getSetting('vatRateBp');
  return array_map(function ($p) use ($vat) {
    $rules = db()->select('price_rules', 'package_id = ?', [$p['id']], ['propertyType', 'areaOverDm2', 'areaUpToDm2', 'netCents'], 'ORDER BY FIELD(property_type, \'apartment\', \'house\'), COALESCE(area_over_dm2, 0)');
    return array_diff_key($p, ['id' => 1]) + ['tiers' => array_map(fn($t) => ['propertyType' => $t['propertyType'], 'areaOverDm2' => $t['areaOverDm2'], 'areaUpToDm2' => $t['areaUpToDm2'], 'grossCents' => grossFromNet($t['netCents'], $vat)], $rules)];
  }, db()->select('packages', 'active = 1', [], ['id', 'level', 'name', 'audience', 'durationLabel', 'includes', 'featured'], 'ORDER BY sort_order'));
}
function siteSettings(): array {
  return ['phone' => getSetting('contactPhone'), 'company' => getSetting('company'), 'hours' => getSetting('workingHours'), 'vatRateBp' => getSetting('vatRateBp'), 'retentionMonths' => getSetting('retentionMonths')];
}
