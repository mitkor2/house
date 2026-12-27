<?php
namespace HC\domain\checklist\completeness;
use HC\domain\checklist\visibility\AnswerIndex;
use function HC\{arr, js_trim, obj};
use function HC\domain\checklist\visibility\{visibleFields, visibleScopes};

/** Free text, internal fields, inventories and extra photos are never demanded. */
function isOptional(array $item): bool {
  return !empty($item['internal']) || in_array($item['type'], ['text', 'photo', 'auto'], true) || ($item['affectsFindings'] ?? null) === false || ($item['type'] === 'photos' && empty($item['min']))
    // Readings are only there when a device was used.
    || ($item['type'] === 'repeater' && $item['key'] === 'reading');
}
/** An open terrace has no height to measure. */
function needsHeight(array $input, ?array $room): bool {
  return !($room && in_array('min_height', arr($input['checklist']['rooms'])[$room['kind']]['skip'] ?? [], true));
}
function filled(array $item, ?array $v, bool $height = true): bool {
  if (!$v) return false;
  $has = fn(string $k) => (arr($v['fact'])[$k] ?? null) !== null;
  return match ($v['t']) {
    'count', 'number' => $v['fact'] !== null,
    'dimensions' => $has('width') && ($item['type'] === 'dimensions2' ? $has('height') : $has('length') && (!$height || $has('height'))),
    'choice', 'text' => js_trim($v['v']) !== '',
    'multi' => $v['v'] !== [],
    // An empty list is an explicit "none"; an untouched question has no value at all.
    default => true,
  };
}
/** An opening without a door has nothing else to describe. */
function hasNoDoor(mixed $fields): bool {
  foreach (arr($fields) as $f) if ($f['t'] === 'choice' && str_starts_with($f['v'], 'Няма врата')) return true;
  return false;
}
/** Labels of the fields still empty in one repeater entry. */
function missingFields(array $item, mixed $fields, array $input): array {
  $fields = arr($fields);
  $noDoor = hasNoDoor($fields);
  return array_values(array_column(array_filter(visibleFields($item, $fields, $input), fn($f) =>
    !in_array($f['type'], ['text', 'photo', 'count', 'auto'], true) && !($noDoor && $f['type'] !== 'room_ref') && !filled($f, $fields[$f['key']] ?? null)), 'label'));
}
/** What is open in one question, or null. */
function missingInItem(array $item, array $scope, ?array $value, int $photos, array $input): ?string {
  if (isOptional($item)) return null;
  if ($item['type'] === 'photos') return in_array($value['t'] ?? null, ['na', 'not_checked'], true) || $photos >= $item['min'] ? null : "{$item['label']}: $photos от {$item['min']}";
  if (!filled($item, $value, needsHeight($input, $scope['room']))) return $item['label'];
  if ($value['t'] !== 'repeater') return null;
  $open = [];
  foreach ($value['entries'] as $i => $e) if ($m = missingFields($item, $e['fields'], $input)) $open[] = '№ ' . ($i + 1) . ': ' . implode(', ', $m);
  return $open ? "{$item['label']} " . implode('; ', $open) : null;
}
/**
 * What is still open before submitting, in the order it is asked; at most one item per question.
 * $photoCounts keys: "scope|questionKey" (kind 'photo', not removed).
 * @return array<array{scope:string,title:string,questionKey:string,label:string}>
 */
function missing(array $input, mixed $photoCounts): array {
  $index = new AnswerIndex($input['answers']);
  $out = [];
  foreach (visibleScopes($input) as $s) {
    // Photos of a room, whichever question they were taken for.
    $photos = array_sum(array_filter(arr($photoCounts), fn($k) => str_starts_with((string) $k, "{$s['scope']}|"), ARRAY_FILTER_USE_KEY));
    foreach ($s['groups'] as $g) foreach ($g['items'] as $item) {
      $label = missingInItem($item, $s, $index->value($s['scope'], $item['key']), $photos, $input);
      if ($label !== null) $out[] = ['scope' => $s['scope'], 'title' => $s['title'], 'questionKey' => $item['key'], 'label' => $label];
    }
  }
  return $out;
}
/** Required questions answered / asked, per scope. */
function progress(array $input, mixed $photoCounts): array|\stdClass {
  $open = [];
  foreach (missing($input, $photoCounts) as $m) $open["{$m['scope']}|{$m['questionKey']}"] = true;
  $out = [];
  foreach (visibleScopes($input) as $s) {
    $items = array_filter(array_merge(...array_column($s['groups'], 'items')), fn($i) => !isOptional($i));
    $out[$s['scope']] = ['total' => count($items), 'done' => count(array_filter($items, fn($i) => !isset($open["{$s['scope']}|{$i['key']}"])))];
  }
  return obj($out);
}
