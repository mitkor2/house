<?php
namespace HC\server\config\prices;
use HC\{AppError, V};
use function HC\{db, not_found};
use function HC\server\audit\audit;
use function HC\server\config\common\{changedFields, publicText};

function packageSchema(): V {
  return V::obj([
    'name' => publicText(60, 2), 'audience' => publicText(200, 2), 'durationLabel' => publicText(60, 2),
    'durationMin' => V::int()->min(15, 'Най-малко 15 минути.')->max(600, 'Най-много 600 минути.'),
    'includes' => V::arr(publicText(120))->max(12, 'Най-много 12 реда.'),
    'featured' => V::bool(), 'active' => V::bool(),
  ]);
}
function savePackage(string $actorId, string $id, mixed $raw): void {
  $data = V::parse(packageSchema(), $raw);
  db()->tx(function () use ($actorId, $id, $data) {
    $before = db()->get('packages', $id, array_keys($data)) ?? throw not_found();
    // One main package at a time.
    if ($data['featured']) db()->update('packages', ['featured' => false], 'id <> ? AND featured = 1', [$id]);
    db()->update('packages', $data, 'id = ?', [$id]);
    audit($actorId, 'package.update', 'package', $id, ['fields' => changedFields($before, $data)]);
  });
}

/** Bands of one property type may touch but not overlap; otherwise two prices would fit one home. */
function overlap(array $rows): bool {
  $over = fn(array $r) => $r['areaOverDm2'] ?? 0;
  $upTo = fn(array $r) => $r['areaUpToDm2'] ?? PHP_INT_MAX;
  foreach ($rows as $i => $a) foreach ($rows as $j => $b)
    if ($j > $i && $a['propertyType'] === $b['propertyType'] && $over($a) < $upTo($b) && $over($b) < $upTo($a)) return true;
  return false;
}
/** Replaces the whole price list of a package. Submitted requests keep their own copy. */
function savePriceRules(string $actorId, string $packageId, mixed $raw): void {
  $area = V::int()->min(1)->nullable();
  $rows = V::parse(V::arr(V::obj([
    'propertyType' => V::enum(['apartment', 'house']), 'areaOverDm2' => $area, 'areaUpToDm2' => $area,
    'netCents' => V::int()->min(1, 'Цената трябва да е над нула.')->max(100_000_000),
  ]), 20), $raw);
  foreach ($rows as $r) if ($r['areaOverDm2'] !== null && $r['areaUpToDm2'] !== null && $r['areaOverDm2'] >= $r['areaUpToDm2']) throw new AppError(422, '„Над“ трябва да е по-малко от „до“.', 'invalid');
  if (overlap($rows)) throw new AppError(422, 'Два реда за един вид имот се застъпват. Поправете площите.', 'invalid');
  db()->tx(function () use ($actorId, $packageId, $rows) {
    // Lock the package so two parallel saves cannot mix their rows.
    db()->lock('packages', $packageId, ['id']) ?? throw not_found();
    db()->delete('price_rules', 'package_id = ?', [$packageId]);
    foreach ($rows as $r) db()->insert('price_rules', $r + ['packageId' => $packageId]);
    audit($actorId, 'price_rules.update', 'package', $packageId, ['rows' => count($rows)]);
  });
}
