<?php
namespace HC\server\seed\base;
use function HC\{db, json_dec, now};
use function HC\domain\checklist\schema\parseChecklist;
use function HC\server\seed\recommendations\seedRecommendations;

/** checklist.json as shipped, plus the one approval the owner already gave (DECISIONS.md D11). It lies in php/ on the hosting and in the project folder here. */
function shippedChecklist(): array {
  $app = dirname(__DIR__, 3);
  $c = json_dec(file_get_contents(is_file("$app/checklist.json") ? "$app/checklist.json" : dirname($app) . '/checklist.json'));
  $c = parseChecklist($c);
  $c['rooms']['storage']['approved'] = true;
  return $c;
}

const PACKAGES = [
  ['level' => 'basic', 'name' => 'Основна', 'audience' => 'Малък апартамент, бърза преценка', 'durationLabel' => '45 до 60 мин', 'durationMin' => 60, 'includes' => ['Стандартен чек-лист', 'Снимки на дефектите', 'Кратък доклад'], 'sortOrder' => 1],
  ['level' => 'detailed', 'name' => 'Детайлна', 'audience' => 'Апартамент или къща, включително панел', 'durationLabel' => '90 до 120 мин', 'durationMin' => 120, 'includes' => ['Конструкция и влага', 'Видими инсталации', 'Подробен доклад', 'Кратка консултация'], 'sortOrder' => 2, 'featured' => true],
  ['level' => 'full', 'name' => 'Цялостна', 'audience' => 'Когато искате и покрив, мазе и общи части', 'durationLabel' => '2 до 3 часа', 'durationMin' => 180, 'includes' => ['Разширена проверка', 'Приоритети за ремонт', 'Последваща консултация'], 'sortOrder' => 3],
];
const DETAILED_PRICES = [
  ['propertyType' => 'apartment', 'areaUpToDm2' => 15000, 'netCents' => 15000],
  ['propertyType' => 'apartment', 'areaOverDm2' => 15000, 'netCents' => 17000],
  ['propertyType' => 'house', 'areaUpToDm2' => 25000, 'netCents' => 17000],
  ['propertyType' => 'house', 'areaOverDm2' => 25000, 'netCents' => 20000],
];

/** Safe to run repeatedly and in production: fills what is missing, never overwrites edits. */
function seedBase(): void {
  db()->tx(function () {
    foreach (PACKAGES as $p) {
      if (db()->count('packages', 'level = ?', [$p['level']])) continue;
      $id = db()->insert('packages', $p)['id'];
      if ($p['level'] === 'detailed') foreach (DETAILED_PRICES as $r) db()->insert('price_rules', $r + ['packageId' => $id]);
    }
    if (!db()->count('checklist_versions')) {
      $content = shippedChecklist();
      db()->insert('checklist_versions', ['label' => "{$content['source']} ({$content['version']})", 'content' => $content, 'publishedAt' => now()]);
    }
    seedRecommendations();
  });
}
