<?php
namespace HC\domain\checklist\edit;
use HC\V;
use function HC\{arr, json_enc, obj};
use function HC\domain\checklist\schema\parseChecklist;
use function HC\domain\checklist\types\numberUnit;
use function HC\domain\wording\forbiddenWord;

/** Edits of a draft questionnaire. Pure: every patch returns a new, validated checklist. */

/** @return array<array{item:array,where:string,group:string}> */
function allItems(array $c): array {
  $out = [];
  foreach ($c['general'] as $s) foreach ($s['items'] as $item) $out[] = ['item' => $item, 'where' => $s['title'], 'group' => "section:{$s['key']}"];
  foreach (arr($c['blocks']) as $key => $b) foreach ($b['items'] as $item) $out[] = ['item' => $item, 'where' => $b['title'], 'group' => "block:$key"];
  return $out;
}
function waits(array $x): bool { return ($x['proposed'] ?? false) || ($x['draft'] ?? false); }

/** Everything added outside the team's checklist, approved or not. */
function approvals(array $c): array {
  $out = [];
  $push = function (string $kind, string $key, ?string $field, string $title, string $where, array $x) use (&$out) {
    $out[] = ['kind' => $kind, 'key' => $key, 'field' => $field, 'title' => $title, 'where' => $where, 'note' => $x['note'] ?? null, 'approved' => ($x['approved'] ?? null) === true];
  };
  foreach ($c['general'] as $s) if (waits($s)) $push('section', $s['key'], null, $s['title'], 'Раздел', $s);
  foreach (arr($c['rooms']) as $key => $r) if (waits($r)) $push('room', (string) $key, null, $r['title'], 'Помещение', $r);
  foreach (allItems($c) as ['item' => $item, 'where' => $where]) {
    if (waits($item)) $push('item', $item['key'], null, $item['label'], $where, $item);
    foreach ($item['fields'] ?? [] as $f) if (waits($f)) $push('field', $item['key'], $f['key'], $f['label'], "$where, {$item['label']}", $f);
  }
  return $out;
}
function groups(array $c): array {
  $out = array_map(fn($s) => ['id' => "section:{$s['key']}", 'title' => $s['title'], 'kind' => 'section', 'items' => $s['items'], 'section' => $s], $c['general']);
  foreach (arr($c['blocks']) as $k => $b) $out[] = ['id' => "block:$k", 'title' => $b['title'], 'kind' => 'block', 'items' => $b['items'], 'section' => null];
  return $out;
}

const NEW_ITEM_TYPES = ['check', 'text', 'choice', 'yesno', 'photos'];
function patchSchema(): V {
  static $s;
  if ($s) return $s;
  $key = V::str()->max(80);
  $level = V::enum(['', 'basic', 'detailed', 'full']);
  $label = V::str()->trim()->min(2, 'Напишете текст.')->max(300)
    ->refine(fn($x) => forbiddenWord($x) === null, 'Текстът съдържа дума, която не се използва: „сертифициран“, „гарантираме“ или „патентован“.');
  $options = V::arr(V::str()->trim()->min(1)->max(100), 30);
  return $s = V::tagged('op', [
    'approve' => V::obj(['op' => V::literal('approve'), 'kind' => V::enum(['section', 'room', 'item', 'field']), 'key' => $key, 'field' => $key->nullable()->opt(), 'approved' => V::bool()]),
    'item' => V::obj([
      'op' => V::literal('item'), 'key' => $key, 'label' => $label, 'enabled' => V::bool(), 'minPackage' => $level, 'onNo' => V::enum(['', 'finding', 'info']), 'severity' => V::enum(['', 'red', 'yellow']),
      'options' => $options,
    ]),
    'section' => V::obj(['op' => V::literal('section'), 'key' => $key, 'title' => $label, 'enabled' => V::bool(), 'minPackage' => $level]),
    'add' => V::obj(['op' => V::literal('add'), 'group' => $key, 'label' => $label, 'type' => V::enum(NEW_ITEM_TYPES), 'minPackage' => $level, 'options' => $options]),
    'rule' => V::obj([
      'op' => V::literal('rule'), 'key' => $key, 'text' => $label, 'norm' => V::str()->trim()->max(200), 'confirmed' => V::bool(),
      'params' => V::rec(V::str()->max(60), V::num('Напишете число.')->refine(fn($n) => $n > 0, 'Числото трябва да е над нула.')->max(1_000_000)),
    ]),
  ]);
}

/** A message for the person editing, in Bulgarian. */
final class EditError extends \RuntimeException {}

/** null removes the property, so untouched questions stay byte-identical to the source. @return string[] names of the changed fields */
function assign(array &$target, array $values): array {
  $changed = [];
  foreach ($values as $k => $v) {
    if (array_key_exists($k, $target) ? $v !== null && json_enc($target[$k]) === json_enc($v) : $v === null) continue;
    if ($v === null) unset($target[$k]);
    else $target[$k] = $v;
    $changed[] = $k;
  }
  return $changed;
}
/** Answers other questions depend on, e.g. „ТЕЦ“ in the heating question. */
function neededOptions(array $c, string $itemKey): array {
  $out = [];
  foreach ([...$c['general'], ...array_column(allItems($c), 'item')] as $x) {
    $v = arr($x['showIf'] ?? null)["answer:$itemKey"] ?? null;
    if (is_array($v)) array_push($out, ...$v);
    elseif (is_string($v) && !preg_match('/^[<>]/', $v)) $out[] = $v;
  }
  return $out;
}
function &findItem(array &$c, string $key): array {
  foreach ($c['general'] as &$s) foreach ($s['items'] as &$i) if ($i['key'] === $key) return $i;
  unset($s, $i);
  if (is_array($c['blocks'])) foreach ($c['blocks'] as &$b) foreach ($b['items'] as &$i) if ($i['key'] === $key) return $i;
  throw new EditError('Въпросът не е намерен. Опреснете страницата.');
}
function &findSection(array &$c, string $key): array {
  foreach ($c['general'] as &$s) if ($s['key'] === $key) return $s;
  throw new EditError('Разделът не е намерен. Опреснете страницата.');
}
/** The item, section, room or field an approval is about; null when there is none. */
function &findWaiting(array &$c, array $patch): ?array {
  $none = null;
  switch ($patch['kind']) {
    case 'section': return findSection($c, $patch['key']);
    case 'item': return findItem($c, $patch['key']);
    case 'room': if (is_array($c['rooms']) && isset($c['rooms'][$patch['key']])) return $c['rooms'][$patch['key']]; return $none;
  }
  $item = &findItem($c, $patch['key']);
  if (isset($item['fields'])) foreach ($item['fields'] as &$f) if ($f['key'] === ($patch['field'] ?? null)) return $f;
  return $none;
}
/** `enabled` is written only when it says something new. */
function enabledValue(bool $on, array $x): ?bool { return $on ? (array_key_exists('enabled', $x) ? true : null) : false; }

/** @param array $patch checked with patchSchema() @return array{checklist:array,changed:string[],target:string} */
function applyPatch(array $c, array $patch): array {
  switch ($patch['op']) {
    case 'approve': {
      $x = &findWaiting($c, $patch);
      if ($x === null || !waits($x)) throw new EditError('Това не чака одобрение. Опреснете страницата.');
      $changed = assign($x, ['approved' => $patch['approved']]);
      $target = ($patch['field'] ?? null) ? "{$patch['key']}.{$patch['field']}" : $patch['key'];
      break;
    }
    case 'item': {
      $item = &findItem($c, $patch['key']);
      $measured = in_array($item['type'], ['number', 'dimensions', 'dimensions2'], true);
      // The unit is read from the label; losing it would silently change what the engineer's number means.
      if ($measured && numberUnit($item) !== numberUnit(['label' => $patch['label']])) throw new EditError('Запазете мерната единица в скоби, например „(см)“.');
      if (isset($item['options'])) {
        if (count(array_unique($patch['options'])) < 2) throw new EditError('Нужни са поне два различни отговора.');
        foreach (neededOptions($c, $item['key']) as $o)
          if (in_array($o, $item['options'], true) && !in_array($o, $patch['options'], true)) throw new EditError("Други въпроси зависят от отговора „{$o}“. Не може да се махне или преименува.");
      }
      $changed = assign($item, ['label' => $patch['label'], 'enabled' => enabledValue($patch['enabled'], $item), 'minPackage' => $patch['minPackage'] ?: null]
        + ($item['type'] === 'check' ? ['onNo' => $patch['onNo'] ?: null, 'severity' => $patch['severity'] ?: null] : [])
        + (isset($item['options']) ? ['options' => $patch['options']] : []));
      $target = $item['key'];
      break;
    }
    case 'section': {
      $s = &findSection($c, $patch['key']);
      $changed = assign($s, ['title' => $patch['title'], 'enabled' => enabledValue($patch['enabled'], $s), 'minPackage' => $patch['minPackage'] ?: null]);
      $target = $s['key'];
      break;
    }
    case 'add': {
      [$kind, $key] = explode(':', $patch['group'], 2) + [1 => ''];
      $items = null;
      if ($kind === 'section') { foreach ($c['general'] as &$g) if ($g['key'] === $key) { $items = &$g['items']; break; } }
      elseif ($kind === 'block' && isset(arr($c['blocks'])[$key])) $items = &$c['blocks'][$key]['items'];
      if ($items === null) throw new EditError('Разделът не е намерен. Опреснете страницата.');
      if ($patch['type'] === 'choice' && count(array_unique($patch['options'])) < 2) throw new EditError('Напишете поне два различни отговора, всеки на нов ред.');
      $used = array_map(fn($x) => $x['item']['key'], allItems($c));
      for ($n = 1; in_array("custom_$n", $used, true); $n++);
      $target = "custom_$n";
      $items[] = ['key' => $target, 'label' => $patch['label'], 'type' => $patch['type']]
        + ($patch['type'] === 'check' ? ['onNo' => 'finding', 'severity' => 'yellow'] : [])
        + ($patch['type'] === 'choice' ? ['options' => $patch['options']] : [])
        + ($patch['minPackage'] ? ['minPackage' => $patch['minPackage']] : []);
      $changed = ['added'];
      break;
    }
    case 'rule': {
      $at = array_search($patch['key'], array_column($c['rules'], 'key'), true);
      if ($at === false) throw new EditError('Правилото не е намерено. Опреснете страницата.');
      $r = &$c['rules'][$at];
      $params = arr($patch['params']);
      [$given, $needed] = [array_keys($params), array_keys(arr($r['params'] ?? null))];
      sort($given, SORT_STRING); sort($needed, SORT_STRING);
      if ($given !== $needed) throw new EditError('Попълнете всички числа на правилото.');
      foreach ($params as $k => $v) if (str_contains((string) $k, 'Mm') && !is_int($v) && floor($v) !== $v) throw new EditError('Милиметрите са цели числа.');
      $changed = assign($r, ['text' => $patch['text'], 'norm' => $patch['norm'] ?: null, 'confirmed' => $patch['confirmed']] + (isset($r['params']) ? ['params' => obj(array_replace(arr($r['params']), $params))] : []));
      $target = $r['key'];
    }
  }
  parseChecklist($c);
  return ['checklist' => $c, 'changed' => $changed, 'target' => $target];
}

const FIELD_LABEL = [
  'label' => 'текст', 'title' => 'заглавие', 'enabled' => 'включен', 'minPackage' => 'пакет', 'onNo' => 'при „Не“', 'severity' => 'ниво', 'options' => 'отговори', 'approved' => 'одобрение',
  'text' => 'текст', 'norm' => 'норма', 'confirmed' => 'потвърждение', 'params' => 'числа',
];
/** Objects are compared by sorted content: the database need not keep the order of keys. */
function canon(mixed $v): string {
  if ($v instanceof \stdClass) $v = (array) $v ?: null;
  elseif (!is_array($v) || array_is_list($v)) return is_array($v) ? '[' . implode(',', array_map(canon(...), $v)) . ']' : json_enc(is_float($v) && floor($v) === $v ? (int) $v : $v);
  if ($v === null) return '{}';
  ksort($v, SORT_STRING);
  return '{' . implode(',', array_map(fn($k, $x) => "$k:" . canon($x), array_keys($v), $v)) . '}';
}
/** @return array<string,array{title:string,where:string,data:array}> */
function flat(array $c): array {
  $m = [];
  foreach ($c['general'] as $s) $m["s:{$s['key']}"] = ['title' => $s['title'], 'where' => 'Раздел', 'data' => array_diff_key($s, ['items' => 1])];
  foreach (arr($c['rooms']) as $k => $r) $m["r:$k"] = ['title' => $r['title'], 'where' => 'Помещение', 'data' => $r];
  foreach (allItems($c) as ['item' => $item, 'where' => $where]) {
    $m["i:{$item['key']}"] = ['title' => $item['label'], 'where' => $where, 'data' => array_diff_key($item, ['fields' => 1])];
    foreach ($item['fields'] ?? [] as $f) $m["f:{$item['key']}.{$f['key']}"] = ['title' => $f['label'], 'where' => $item['label'], 'data' => $f];
  }
  foreach ($c['rules'] as $r) $m["n:{$r['key']}"] = ['title' => $r['text'], 'where' => 'Правило', 'data' => $r];
  return $m;
}
/** What publishing `to` changes compared with `from`. */
function diffChecklists(array $from, array $to): array {
  [$a, $b] = [flat($from), flat($to)];
  $out = [];
  foreach ($b as $k => $x) {
    $old = $a[$k] ?? null;
    if (!$old) { $out[] = ['title' => $x['title'], 'where' => $x['where'], 'what' => ['нов']]; continue; }
    $what = [];
    foreach (array_keys($old['data'] + $x['data']) as $f) {
      $same = array_key_exists($f, $old['data']) && array_key_exists($f, $x['data']) && canon($old['data'][$f]) === canon($x['data'][$f]);
      if (!$same) $what[] = FIELD_LABEL[$f] ?? $f;
    }
    if ($what) $out[] = ['title' => $x['title'], 'where' => $x['where'], 'what' => $what];
  }
  foreach (array_diff_key($a, $b) as $x) $out[] = ['title' => $x['title'], 'where' => $x['where'], 'what' => ['махнат']];
  return $out;
}
