<?php
namespace HC\domain\checklist\visibility;
use function HC\arr;

/**
 * $input everywhere: {checklist, context, packageLevel, rooms, answers: {scope, questionKey, value, note?}[]}, the shapes of src/domain/checklist/types.ts.
 */
const LEVEL = ['basic' => 0, 'detailed' => 1, 'full' => 2];
/** proposed/draft content is unusable until an admin approves it. */
function isApproved(array $x): bool {
  return ($x['enabled'] ?? null) !== false && (!(($x['proposed'] ?? false) || ($x['draft'] ?? false)) || ($x['approved'] ?? null) === true);
}
function inPackage(?string $min, string $level): bool { return !$min || LEVEL[$level] >= LEVEL[$min]; }

final class AnswerIndex {
  private array $map = [];
  public function __construct(array $answers) { foreach ($answers as $a) $this->map["{$a['scope']}|{$a['questionKey']}"] = $a; }
  public function get(string $scope, string $key): ?array { return $this->map["$scope|$key"] ?? null; }
  public function value(string $scope, string $key): ?array { return $this->map["$scope|$key"]['value'] ?? null; }
}

function comparable(?array $v): array|int|null {
  return match ($v['t'] ?? null) {
    'check', 'choice' => [$v['v']],
    'multi' => $v['v'],
    'yesno' => [$v['v'] ? 'yes' : 'no'],
    'count', 'number' => $v['fact'],
    default => null,
  };
}
function matches(string|bool|array $expected, array|int|bool|null $actual): bool {
  if ($actual === null) return false;
  if (is_bool($expected)) return $actual === $expected;
  if (is_string($expected)) {
    if (preg_match('/^([<>])(-?\d+)$/D', $expected, $m)) return is_int($actual) && ($m[1] === '>' ? $actual > (int) $m[2] : $actual < (int) $m[2]);
    return is_array($actual) && in_array($expected, $actual, true);
  }
  return is_array($actual) && array_intersect($expected, $actual) !== [];
}
/**
 * Unknown or unanswered dependencies hide the question. All conditions must hold.
 * @param callable(string):?array $answer
 * @param ?callable(string):?array $field
 */
function showIfHolds(mixed $showIf, array $input, callable $answer, ?callable $field = null): bool {
  $c = $input['context'];
  foreach (arr($showIf) as $key => $expected) {
    $key = (string) $key;
    $actual = match (true) {
      str_starts_with($key, 'answer:') => comparable($answer(substr($key, 7))),
      str_starts_with($key, 'field:') => comparable($field ? $field(substr($key, 6)) : null),
      $key === 'stage' => [$c['stage']],
      $key === 'property.type' => [$c['propertyType']],
      $key === 'property.floor' => $c['floor'],
      $key === 'property.hasGas' => $c['hasGas'],
      $key === 'property.hasTerrace' => in_array('terrace', array_column($input['rooms'], 'kind'), true),
      default => null,
    };
    if (!matches($expected, $actual)) return false;
  }
  return true;
}
/** Repeater fields visible for one entry. */
function visibleFields(array $item, mixed $fields, array $input): array {
  $fields = arr($fields);
  return array_values(array_filter($item['fields'] ?? [], fn($f) => isApproved($f) && showIfHolds($f['showIf'] ?? null, $input, fn() => null, fn($k) => $fields[$k] ?? null)));
}

/** @return array<array{scope:string,title:string,room:?array,groups:array<array{key:string,title:string,items:array}>}> everything that is asked in this inspection, in order. Hidden answers are kept but never appear here. */
function visibleScopes(array $input): array {
  ['checklist' => $checklist, 'packageLevel' => $level, 'rooms' => $rooms] = $input;
  $index = new AnswerIndex($input['answers']);
  $blocks = arr($checklist['blocks']);
  $types = arr($checklist['rooms']);

  /** @return array<string,bool> keys of the visible items */
  $shownIn = function (array $items, string $scope, ?string $kind) use ($index, $input, $level): array {
    $byKey = array_column($items, null, 'key');
    $shown = [];
    $visible = function (array $item) use (&$visible, &$shown, $byKey, $scope, $kind, $index, $input, $level): bool {
      if (isset($shown[$item['key']])) return $shown[$item['key']];
      $shown[$item['key']] = false; // cycle guard
      return $shown[$item['key']] = $item['type'] !== 'auto' && isApproved($item) && empty($item['onlyFor']) && inPackage($item['minPackage'] ?? null, $level)
        && (!isset($item['askIn']) || ($kind !== null && in_array($kind, $item['askIn'], true)))
        && showIfHolds($item['showIf'] ?? null, $input, function (string $key) use (&$visible, $byKey, $scope, $index) {
          // An answer hidden by its own condition must not keep its dependants alive.
          if (isset($byKey[$key]) && !$visible($byKey[$key])) return null;
          return ($index->get($scope, $key) ?? $index->get('general', $key))['value'] ?? null;
        });
    };
    foreach ($items as $i) $visible($i);
    return $shown;
  };
  $only = fn(array $items, array $shown) => array_values(array_filter($items, fn($i) => $shown[$i['key']]));
  $filled = fn(array $groups) => array_values(array_filter($groups, fn($g) => $g['items'] !== []));

  $sections = array_filter($checklist['general'], fn($s) => isApproved($s) && inPackage($s['minPackage'] ?? null, $level) && showIfHolds($s['showIf'] ?? null, $input, fn($k) => $index->value('general', $k)));
  $out = [['scope' => 'general', 'title' => 'Общо за имота', 'room' => null, 'groups' => $filled(array_map(fn($s) => ['key' => $s['key'], 'title' => $s['title'], 'items' => $only($s['items'], $shownIn($s['items'], 'general', null))], $sections))]];
  usort($rooms, fn($a, $b) => $a['sortOrder'] <=> $b['sortOrder']);
  foreach ($rooms as $room) {
    $type = $types[$room['kind']] ?? null;
    if (!$type || !isApproved($type)) continue;
    $shown = $shownIn(array_merge(...array_map(fn($k) => $blocks[$k]['items'] ?? [], $type['blocks'])), $room['id'], $room['kind']);
    $out[] = ['scope' => $room['id'], 'title' => $room['name'], 'room' => $room, 'groups' => $filled(array_map(fn($k) => ['key' => $k, 'title' => $blocks[$k]['title'] ?? $k, 'items' => $only($blocks[$k]['items'] ?? [], $shown)], $type['blocks']))];
  }
  return $out;
}
