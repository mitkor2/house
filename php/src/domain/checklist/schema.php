<?php
namespace HC\domain\checklist\schema;
use HC\{Invalid, V};
use function HC\arr;

const NOT_CHECKED = ['no_access', 'behind_furniture', 'no_device', 'no_plan', 'other'];
const LEVELS = ['basic', 'detailed', 'full'];
const TYPES = ['check', 'count', 'number', 'dimensions', 'dimensions2', 'choice', 'multi', 'condition', 'text', 'photos', 'photo', 'repeater', 'room_ref', 'yesno', 'auto'];
const SEVERITIES = ['red', 'yellow', 'green', 'info'];

function answerValueSchema(): V {
  static $s;
  if ($s) return $s;
  $int = V::int()->min(0)->max(10_000_000);
  $nullish = $int->nullable()->opt();
  $dims = V::obj(['length' => $nullish, 'width' => $nullish, 'height' => $nullish])->map(\HC\obj(...));
  $of = fn(string $t, array $shape) => V::obj(['t' => V::literal($t)] + $shape);
  $simple = [
    'na' => $of('na', []),
    'not_checked' => $of('not_checked', ['reason' => V::enum(NOT_CHECKED), 'detail' => V::str()->max(500)->opt()]),
    'check' => $of('check', ['v' => V::enum(['yes', 'no', 'extra'])]),
    'count' => $of('count', ['fact' => $int->nullable(), 'project' => $nullish, 'split' => V::rec(V::str()->max(40), $int)->opt()]),
    'number' => $of('number', ['fact' => $int->nullable(), 'project' => $nullish]),
    'dimensions' => $of('dimensions', ['fact' => $dims, 'project' => $dims->opt()]),
    'choice' => $of('choice', ['v' => V::str()->max(100)]),
    'multi' => $of('multi', ['v' => V::arr(V::str()->max(100), 30)]),
    'text' => $of('text', ['v' => V::str()->max(4000)]),
    'yesno' => $of('yesno', ['v' => V::bool()]),
    'photo' => $of('photo', ['photoId' => V::uuid()]),
  ];
  return $s = V::tagged('t', $simple + ['repeater' => $of('repeater', [
    'entries' => V::arr(V::obj(['id' => V::uuid(), 'fields' => V::rec(V::str()->max(60), V::tagged('t', $simple))]), 100),
  ])]);
}
function contextSchema(): V {
  return V::obj([
    'propertyType' => V::enum(['apartment', 'house']), 'stage' => V::enum(['old', 'new']),
    'construction' => V::enum(['panel', 'epk', 'brick', 'monolith', 'wood_beam', 'unknown']),
    'floor' => V::int()->min(-5)->max(100)->nullable(), 'above20m' => V::bool(), 'hasGas' => V::bool(), 'hasPlan' => V::bool(),
  ]);
}

/** Structural check plus references: every block, rule and showIf target must exist. */
function checklistSchema(): V {
  static $s;
  if ($s) return $s;
  $bool = V::bool()->opt();
  $strings = V::arr(V::str());
  $flags = [
    'proposed' => $bool, 'draft' => $bool, 'approved' => $bool, 'enabled' => $bool, 'minPackage' => V::enum(LEVELS)->opt(),
    'showIf' => V::rec(V::str(), V::union(V::str(), V::bool(), $strings))->opt(), 'note' => V::str()->opt(),
  ];
  $item = V::obj([
    'key' => V::re('/^[a-z0-9_]+$/D'), 'label' => V::str()->min(1), 'type' => V::enum(TYPES), 'onNo' => V::enum(['finding', 'info'])->opt(),
    'severity' => V::enum(['red', 'yellow'])->opt(), 'options' => $strings->opt(), 'rules' => $strings->opt(),
  ] + $flags, loose: true);
  $title = V::str()->min(1);
  $severity = V::enum(SEVERITIES);
  return $s = V::obj([
    'version' => V::str(), 'source' => V::str(), 'answers' => V::rec(V::str(), V::str()), 'conventions' => $strings, 'conditionScale' => $strings->min(2),
    'general' => V::arr(V::obj(['key' => V::str(), 'title' => $title, 'items' => V::arr($item)] + $flags, loose: true)),
    'blocks' => V::rec(V::str(), V::obj(['title' => $title, 'items' => V::arr($item)], loose: true)),
    'rooms' => V::rec(V::str(), V::obj(['title' => $title, 'blocks' => $strings], loose: true)),
    'rules' => V::arr(V::obj([
      'key' => V::str(), 'text' => V::str(), 'params' => V::rec(V::str(), V::num())->opt(), 'severity' => V::union($severity, V::obj(['new' => $severity, 'old' => $severity])), 'confirmed' => V::bool(),
    ], loose: true)),
  ], loose: true)->map(function (array $c) {
    // Like toResult() over several zod issues without a path: the last message is the one shown.
    $fail = null;
    $items = array_merge(...array_column($c['general'], 'items'), ...array_column(array_values(arr($c['blocks'])), 'items'));
    $keys = [];
    $ruleKeys = array_column($c['rules'], 'key');
    foreach ($items as $i) {
      if (isset($keys[$i['key']])) $fail = "Повтарящ се ключ: {$i['key']}";
      $keys[$i['key']] = true;
      foreach ($i['rules'] ?? [] as $r) if (!in_array($r, $ruleKeys, true)) $fail = "Непознато правило: $r";
    }
    foreach ($items as $i)
      foreach (array_keys(arr($i['showIf'] ?? null)) as $k)
        if (str_starts_with((string) $k, 'answer:') && !isset($keys[substr($k, 7)])) $fail = "Непознат въпрос в условие: $k";
    foreach (arr($c['rooms']) as $r) foreach ($r['blocks'] as $b) if (!isset(arr($c['blocks'])[$b])) $fail = "Непознат блок: $b";
    return $fail ? throw new Invalid(['' => $fail]) : $c;
  });
}
function parseChecklist(mixed $raw): array { return V::parse(checklistSchema(), $raw); }
