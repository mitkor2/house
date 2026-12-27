<?php
namespace HC\domain\report\build;
use function HC\{arr, iso, js_trim};
use function HC\domain\checklist\completeness\hasNoDoor;
use function HC\domain\checklist\types\numberUnit;
use function HC\domain\checklist\visibility\{isApproved, visibleFields, visibleScopes};
use function HC\domain\units\{formatArea, formatCentimetres, formatMetres};
use const HC\domain\labels\{NOT_A_CERTIFICATE, NOT_CHECKED_LABEL};

const GENERAL = 'Общо за имота';
const UNMARKED = 'Не е отбелязано';
const GOOD_CONDITION = ['Добро', 'Много добро'];
const BAD_CONDITION = 'Компрометирано';
/** Blocks and lists that are filled in only when there is something to write. */
const OPTIONAL_BLOCKS = ['measure', 'inventory', 'notes'];
const SURFACE_BLOCK = 'condition';
const OUTLET_BLOCKS = ['electric', 'tv_net', 'heating_room'];
/** Plain names for questions that wait for approval; their labels are worded as a good answer. */
const PLAIN_NAME = [
  'no_mold' => 'мухъл', 'electric_ok' => 'здравина на видимите ключове и контакти', 'tiles_ok' => 'плочки и фуги',
  'riser_count' => 'брой вертикални щрангове', 'riser_material' => 'материал на щранговете', 'enclosed' => 'усвояване на терасата',
  'reading' => 'измервания с уред', 'yard_drain' => 'отводняване на двора',
];

function lowerFirst(string $s): string { return preg_match('/^\p{Lu}\p{Ll}/u', $s) ? mb_strtolower(mb_substr($s, 0, 1)) . mb_substr($s, 1) : $s; }
/** Drops the hints meant for the person who types: (м), (бр.). */
function cleanLabel(string $s): string { return js_trim(preg_replace('/\s*\((м|см|бр\.|кв\.м|бр\. в бележка|обичайно под прозореца)\)/u', '', $s)); }
function plainName(array $i): string { return PLAIN_NAME[$i['key']] ?? lowerFirst(explode(':', cleanLabel($i['label']))[0]); }
function isInternal(array $i): bool { return ($i['internal'] ?? null) === true; }
/** Free text, photos and references are not questions that can be left unchecked. */
function isAsked(array $i): bool { return !isInternal($i) && !in_array($i['type'], ['text', 'photos', 'photo', 'room_ref', 'auto'], true); }
function trimmed(?string $s): ?string { $t = js_trim($s ?? ''); return $t === '' ? null : $t; }
function blank(?array $v): bool {
  if (!$v) return true;
  return match ($v['t']) {
    'number', 'count' => ($v['fact'] ?? null) === null,
    'text', 'choice' => js_trim($v['v']) === '',
    'multi' => $v['v'] === [],
    'dimensions' => (fn(array $f) => !isset($f['length']) && !isset($f['width']) && !isset($f['height']))(arr($v['fact'])),
    default => false,
  };
}
function formatDims(array $d): string {
  $parts = array_filter([$d['length'] ?? null, $d['width'] ?? null, $d['height'] ?? null], fn($x) => $x !== null);
  return $parts ? implode(' × ', array_map(fn($p) => str_replace(' м', '', formatMetres($p)), $parts)) . ' м' : '';
}
function formatNumber(array $i, int $n): string { return match (numberUnit($i)) { 'm' => formatMetres($n), 'cm' => formatCentimetres($n), 'm2' => formatArea($n) }; }

/** Answer as printed text; null when there is nothing to print. */
function valueText(array $item, ?array $v): ?string {
  if (blank($v)) return null;
  switch ($v['t']) {
    case 'check': return $v['v'] === 'yes' ? 'да' : ($v['v'] === 'no' ? 'не' : lowerFirst($item['extraAnswer'] ?? 'друго'));
    case 'yesno': return $v['v'] ? 'да' : 'не';
    case 'choice': case 'text': return js_trim($v['v']);
    case 'multi': return implode(', ', $v['v']);
    case 'count':
      $split = array_filter(arr($v['split'] ?? null), fn($n) => $n > 0);
      $split = implode(', ', array_map(fn($k, $n) => "$k $n", array_keys($split), $split));
      return $v['fact'] . ($split !== '' ? " ($split)" : '') . (isset($v['project']) ? ", по проект {$v['project']}" : '');
    case 'number': return formatNumber($item, $v['fact']) . (isset($v['project']) ? ', ' . (numberUnit($item) === 'm2' ? 'по документ' : 'по проект') . ' ' . formatNumber($item, $v['project']) : '');
    case 'dimensions':
      $p = formatDims(arr($v['project'] ?? null));
      return formatDims(arr($v['fact'])) . ($p !== '' ? ", по проект $p" : '');
    default: return null;
  }
}

function approveAll(array $c): array {
  $yes = fn(array $x) => ['approved' => true] + $x;
  $c['general'] = array_map(fn($s) => $yes(['items' => array_map($yes, $s['items'])] + $s), $c['general']);
  $c['blocks'] = array_map(fn($b) => ['items' => array_map($yes, $b['items'])] + $b, arr($c['blocks']));
  $c['rooms'] = array_map($yes, arr($c['rooms']));
  return $c;
}

/** What this inspection does not cover: other packages, question groups without approval, known gaps. */
function outOfScope(array $input, array $asked): array {
  $out = [];
  $c = $input['checklist'];
  $missing = function (array $scopes) use ($asked) {
    $seen = $list = [];
    foreach ($scopes as $s) foreach ($s['groups'] as $g) foreach ($g['items'] as $i) {
      if (!isAsked($i) || isset($asked["{$s['scope']}|{$i['key']}"]) || isset($seen[$i['key']])) continue;
      $seen[$i['key']] = true;
      $list[] = ['group' => $g['key'], 'item' => $i];
    }
    return $list;
  };
  $names = fn(array $list) => implode(', ', array_map(fn($m) => plainName($m['item']), $list));
  $byPackage = $missing(visibleScopes(['packageLevel' => 'full'] + $input));
  // The admin sets the package of a question or of a whole section (D9).
  $fullSections = array_column(array_filter($c['general'], fn($s) => ($s['minPackage'] ?? null) === 'full'), 'key');
  $fullOnly = fn($m) => ($m['item']['minPackage'] ?? null) === 'full' || in_array($m['group'], $fullSections, true);
  $lower = array_filter($byPackage, fn($m) => !$fullOnly($m));
  $full = array_filter($byPackage, $fullOnly);
  if ($lower) $out[] = "Влизат от пакет „Детайлна“ нагоре и не са проверени: {$names($lower)}.";
  if ($full) $out[] = "Влизат само в пакет „Цялостна“ и не са проверени: {$names($full)}.";
  $inPackage = array_column(array_column($byPackage, 'item'), 'key', 'key');
  $waiting = array_filter($missing(visibleScopes(['packageLevel' => 'full', 'checklist' => approveAll($c)] + $input)), fn($m) => !isset($inPackage[$m['item']['key']]));
  // Room types without approval are listed under "not checked" with the room's own name.
  $types = arr($c['rooms']);
  $unapproved = array_merge(...array_values(array_map(fn($r) => isApproved($r) ? [] : $r['blocks'], $types)));
  $usable = array_merge(...array_map(fn($r) => isset($types[$r['kind']]) && isApproved($types[$r['kind']]) ? $types[$r['kind']]['blocks'] : [], $input['rooms']));
  $own = array_filter($waiting, fn($m) => !in_array($m['group'], $unapproved, true) || in_array($m['group'], $usable, true));
  $sections = array_filter(array_column($c['general'], null, 'key'), fn($s) => !isApproved($s));
  foreach ($sections as $s) {
    $items = array_filter($own, fn($m) => $m['group'] === $s['key']);
    if ($items) $out[] = "{$s['title']}, не е проверявано: {$names($items)}.";
  }
  $single = array_filter($own, fn($m) => !isset($sections[$m['group']]));
  if ($single) $out[] = "Не влизат във въпросника и не са проверени системно: {$names($single)}. Ако инженерът е видял проблем, той е описан като констатация.";
  if ($input['context']['propertyType'] === 'apartment' && !array_filter(array_keys($asked), fn($k) => str_contains($k, '|roof_cover'))) $out[] = 'Покривът на сградата не е проверен.';
  return $out;
}

/**
 * Pure and deterministic: the same input always gives the same snapshot.
 * Copies named fields only, so fees, partners, contacts and internal notes cannot slip in.
 */
function buildReport(array $b): array {
  $input = $b['input'];
  $overrides = arr($b['textOverrides']);
  $context = $input['context'];
  $answers = [];
  foreach ($input['answers'] as $a) $answers["{$a['scope']}|{$a['questionKey']}"] = $a['value'];
  $scopes = visibleScopes($input);
  $asked = [];
  foreach ($scopes as $s) foreach ($s['groups'] as $g) foreach ($g['items'] as $i) $asked["{$s['scope']}|{$i['key']}"] = count($asked);
  $byScope = array_column($scopes, null, 'scope');
  $allRooms = $input['rooms'];
  usort($allRooms, fn($x, $y) => $x['sortOrder'] <=> $y['sortOrder']);

  // Two rooms may carry the same name; the report must tell them apart.
  $names = $used = [];
  $total = array_count_values(array_column($allRooms, 'name'));
  foreach ($allRooms as $r) {
    $n = $used[$r['name']] = ($used[$r['name']] ?? 0) + 1;
    $names[$r['id']] = $total[$r['name']] > 1 ? "{$r['name']} ($n)" : $r['name'];
  }
  $sectionOf = function (?string $key) use ($input) {
    foreach ($input['checklist']['general'] as $s) foreach ($s['items'] as $i) if ($i['key'] === $key) return $s['title'];
    return null;
  };

  // A door is answered once for the whole home but belongs to the room it leads to.
  $doorRoom = [];
  foreach ($input['answers'] as $a)
    if ($a['value']['t'] === 'repeater')
      foreach ($a['value']['entries'] as $e) {
        $to = arr($e['fields'])['to'] ?? null;
        $ref = $to && in_array($to['t'], ['choice', 'text'], true) ? $to['v'] : null;
        if ($ref !== null && $ref !== '') foreach ($allRooms as $r) if ($r['id'] === $ref || $r['name'] === $ref) { $doorRoom[$e['id']] = $r['id']; break; }
      }

  $live = array_values(array_filter($b['findings'], fn($f) => $f['active'] && ($f['scope'] === 'general' || isset($names[$f['scope']]))));
  $defects = array_values(array_filter($live, fn($f) => $f['severity'] === 'red' || $f['severity'] === 'yellow'));
  $homeOf = fn(array $f) => $f['scope'] === 'general' && $f['entryId'] ? $doorRoom[$f['entryId']] ?? $f['scope'] : $f['scope'];
  $placeOf = fn(array $f) => ($home = $homeOf($f)) === 'general' ? $sectionOf($f['questionKey']) ?? GENERAL : $names[$home];
  $any = function (array $list, string $scope, string $key, ?string $entry) {
    foreach ($list as $f) if ($f['scope'] === $scope && $f['questionKey'] === $key && (!$entry || !$f['entryId'] || $f['entryId'] === $entry)) return true;
    return false;
  };
  $hasDefect = fn(string $scope, string $key, ?string $entry = null) => $any($defects, $scope, $key, $entry);
  $hasRow = fn(string $scope, string $key, ?string $entry = null) => $any($live, $scope, $key, $entry);
  /** The finding of one failed field says nothing about another field of the same window. */
  $hasFieldRow = function (string $scope, string $key, string $entry, string $field) use ($live) {
    foreach ($live as $f)
      if ($f['scope'] === $scope && $f['questionKey'] === $key && (!$f['entryId'] || $f['entryId'] === $entry) && (!str_starts_with($f['dedupeKey'], "$scope|$key.") || str_starts_with($f['dedupeKey'], "$scope|$key.$field|"))) return true;
    return false;
  };

  $photos = array_column($b['photos'], null, 'id');
  $photo = function (?string $id) use ($photos): ?array {
    $p = $id ? $photos[$id] ?? null : null;
    return $p ? ['id' => $p['id'], 'storageKey' => $p['storageKey'], 'caption' => trimmed($p['caption']), 'width' => $p['width'], 'height' => $p['height']] : null;
  };

  $notChecked = $notes = $ok = $rooms = $measurements = $inventory = $greenScopes = $doors = $withoutProject = [];
  $reasonOf = fn(array $x) => NOT_CHECKED_LABEL[$x['reason']] . (trimmed($x['detail'] ?? null) !== null ? ': ' . js_trim($x['detail']) : '');

  foreach ($scopes as $s) {
    $scope = $s['scope'];
    $scopeName = $s['room'] ? $names[$s['room']['id']] : GENERAL;
    $page = ['name' => $scopeName, 'kind' => $s['room']['kind'] ?? 'general', 'dimensions' => null, 'area' => null, 'surfaces' => [], 'windows' => [], 'doors' => [], 'outlets' => [], 'other' => []];
    $noProject = [];
    // One unit = one room, or one section of the general part (D14).
    foreach ($s['room'] ? [$s['groups']] : array_map(fn($g) => [$g], $s['groups']) as $groups) {
      $unit = $s['room'] ? $scopeName : $groups[0]['title'];
      $good = $goodSurfaces = [];
      $checked = 0;
      $open = false;
      $unchecked = function (string $item, string $reason) use (&$open, &$notChecked, $unit) { $open = true; $notChecked[] = ['room' => $unit, 'item' => $item, 'reason' => $reason]; };
      foreach ($groups as $g) foreach ($g['items'] as $item) {
        $key = $item['key'];
        if (isInternal($item) || $g['key'] === 'notes' || $item['type'] === 'photos' || $item['type'] === 'photo') continue;
        $label = cleanLabel($item['label']);
        $v = $answers["$scope|$key"] ?? null;
        $t = $v['t'] ?? null;
        if ($t === 'na') continue;
        if ($t === 'not_checked') { $unchecked($label, $reasonOf($v)); continue; }

        if ($item['type'] === 'repeater') {
          if ($t !== 'repeater') {
            if (!in_array($g['key'], OPTIONAL_BLOCKS, true)) $unchecked($label, UNMARKED);
            continue;
          }
          if ($v['entries']) $checked++;
          foreach ($v['entries'] as $n => $e) {
            $fields = arr($e['fields']);
            $id = $e['id'];
            $f = fn(string $k) => valueText(['key' => $k, 'label' => '', 'type' => 'text'], $fields[$k] ?? null);
            if ($g['key'] === 'measure') {
              $p = $fields['photo'] ?? null;
              $pid = null;
              if (($p['t'] ?? null) === 'photo') $pid = $p['photoId'];
              else foreach ($b['photos'] as $x) if ($x['entryId'] === $id) { $pid = $x['id']; break; }
              $measurements[] = [
                'room' => $scopeName, 'device' => $f('device') ?? '', 'place' => $f('place') ?? '', 'value' => implode(' ', array_filter([$f('value'), $f('unit')], fn($x) => $x !== null && $x !== '')),
                'problem' => ($fields['problem']['t'] ?? null) === 'yesno' ? $fields['problem']['v'] : null, 'photo' => $photo($pid),
              ];
              continue;
            }
            if ($g['key'] === 'inventory') {
              $qty = $fields['qty'] ?? null;
              $inventory[] = ['room' => $scopeName, 'name' => $f('name') ?? 'Без име', 'qty' => ($qty['t'] ?? null) === 'count' ? $qty['fact'] ?? null : null, 'mount' => $f('mount'), 'condition' => $f('condition'), 'works' => $f('works'), 'note' => $f('note')];
              continue;
            }
            $leadsTo = $doorRoom[$id] ?? null;
            $entryName = $leadsTo && $key === 'door' ? "$label към {$names[$leadsTo]}" : (count($v['entries']) > 1 ? $label . ' ' . ($n + 1) : $label);
            $gaps = $text = [];
            [$w, $h] = [$fields['width'] ?? null, $fields['height'] ?? null];
            $size = ($w['t'] ?? null) === 'number' && isset($w['fact']) && ($h['t'] ?? null) === 'number' && isset($h['fact']) ? formatDims(['width' => $w['fact'], 'height' => $h['fact']]) : null;
            if ($size) $text[] = $size;
            foreach (visibleFields($item, $fields, $input) as $fi) {
              $fv = $fields[$fi['key']] ?? null;
              $ft = $fv['t'] ?? null;
              $fl = cleanLabel($fi['label']);
              if ($fi['type'] === 'room_ref' || $ft === 'na' || (blank($fv) && hasNoDoor($fields))) continue;
              if ($ft === 'not_checked' || blank($fv)) {
                if (isAsked($fi)) $gaps[$ft === 'not_checked' ? $reasonOf($fv) : UNMARKED][] = lowerFirst($fl);
                continue;
              }
              if ($size && ($fi['key'] === 'width' || $fi['key'] === 'height')) continue;
              $x = valueText($fi, $fv) ?? '';
              $text[] = in_array($fi['key'], ['frame', 'material', 'note'], true) ? $x : lowerFirst($fl) . ': ' . lowerFirst($x);
              $defect = $hasDefect($scope, $key, $id);
              if ($ft === 'check' && $fv['v'] === 'yes' && !$defect) $good[] = "$entryName: " . lowerFirst($fl);
              if ($fi['key'] === 'condition' && $ft === 'choice' && in_array($fv['v'], GOOD_CONDITION, true) && !$defect) $good[] = "$entryName: " . lowerFirst($fv['v']) . ' състояние';
              if ($fi['key'] === 'condition' && $ft === 'choice' && $fv['v'] === BAD_CONDITION && !$defect) {
                $open = true;
                if (!$hasRow($scope, $key, $id)) $notes[] = ['room' => $unit, 'text' => "$entryName: отбелязано е „{$fv['v']}“."];
              }
              if ($ft === 'check' && $fv['v'] === 'no') {
                if (($fi['onNo'] ?? null) === 'finding' && !$defect) $open = true;
                if (!$hasFieldRow($scope, $key, $id, $fi['key'])) $notes[] = ['room' => $unit, 'text' => "$entryName, " . lowerFirst($fl) . ': отбелязано е „Не“.'];
              }
            }
            foreach ($gaps as $reason => $list) $unchecked("$entryName: " . implode(', ', $list), (string) $reason);
            if (!$text) continue;
            $line = implode(', ', $text);
            if ($key === 'window') $page['windows'][] = $line;
            elseif ($key === 'door') $doors[$leadsTo ?? $scope][] = $line;
            else $page['other'][] = ['label' => $entryName, 'value' => $line];
          }
          continue;
        }

        if (blank($v)) {
          if (isAsked($item)) $unchecked($label, UNMARKED);
          continue;
        }
        // A plain fact, such as the kind of heating, is not a check: alone it makes nothing green.
        if ($item['type'] === 'check' || $item['type'] === 'condition' || !empty($item['rules'])) $checked++;
        $byProject = $v['project'] ?? null;
        $comparable = is_int($byProject) || is_float($byProject) || ($byProject !== null && formatDims(arr($byProject)) !== '');
        if (($item['withProject'] ?? false) && !empty($item['rules']) && !$comparable) $noProject[] = lowerFirst(explode(':', $label)[0]);

        if ($t === 'check') {
          $onNo = $item['onNo'] ?? null;
          if ($v['v'] === 'yes') {
            if (!$hasDefect($scope, $key)) $good[] = $label;
          } elseif ($v['v'] === 'extra') {
            if ($onNo === 'finding') { if (!$hasDefect($scope, $key)) $unchecked($label, $item['extraAnswer'] ?? UNMARKED); }
            else $page['other'][] = ['label' => $label, 'value' => $item['extraAnswer'] ?? ''];
          } elseif (!$hasDefect($scope, $key)) {
            // A "no" never disappears: without a finding it is stated as it was marked.
            if ($onNo === 'finding') $open = true;
            if (!$hasRow($scope, $key)) $notes[] = ['room' => $unit, 'text' => "$label: отбелязано е „Не“."];
          }
          continue;
        }
        $text = valueText($item, $v);
        if ($text === null || $text === '') continue;
        if ($item['type'] === 'dimensions' && $t === 'dimensions') {
          $page['dimensions'] = $text;
          $d = arr($v['fact']);
          [$l, $w, $h] = [$d['length'] ?? null, $d['width'] ?? null, $d['height'] ?? null];
          if ($l !== null && $w !== null) $page['area'] = formatArea(intdiv($l * $w + 5000, 10_000));
          $gaps = array_keys(array_filter(['дължина' => $l === null, 'широчина' => $w === null, 'височина' => $h === null]));
          if ($gaps) $unchecked('Размери: ' . implode(', ', $gaps), UNMARKED);
        } elseif ($item['type'] === 'condition') {
          $page['surfaces'][] = ['label' => $label, 'value' => $text];
          if ($t === 'choice' && $v['v'] === BAD_CONDITION && !$hasDefect($scope, $key)) {
            $open = true;
            if (!$hasRow($scope, $key)) $notes[] = ['room' => $unit, 'text' => "$label: отбелязано е „{$v['v']}“."];
          }
          if ($t === 'choice' && in_array($v['v'], GOOD_CONDITION, true) && !$hasDefect($scope, $key)) $goodSurfaces[$v['v']][] = $label;
        } elseif ($t === 'dimensions') {
          $page['other'][] = ['label' => $label, 'value' => $text];
          $d = arr($v['fact']);
          $gaps = array_keys(array_filter(['широчина' => !isset($d['width']), 'височина' => !isset($d['height'])]));
          if ($gaps) $unchecked(explode(':', $label)[0] . ': ' . implode(', ', $gaps), UNMARKED);
        } else $page[$g['key'] === SURFACE_BLOCK ? 'surfaces' : (in_array($g['key'], OUTLET_BLOCKS, true) ? 'outlets' : 'other')][] = ['label' => $label, 'value' => $text];
      }
      foreach ($goodSurfaces as $state => $list) $good[] = implode(', ', array_map(fn($n, $l) => $n ? lowerFirst($l) : $l, array_keys($list), $list)) . ': ' . lowerFirst($state) . ' състояние';
      if ($good) $ok[] = ['room' => $unit, 'items' => $good];
      $keys = array_column($groups[0]['items'] ?? [], 'key');
      $hit = array_filter($defects, fn($f) => $s['room'] ? $homeOf($f) === $scope || $f['scope'] === $scope : $f['scope'] === 'general' && in_array($f['questionKey'], $keys, true));
      if ($checked > 0 && !$open && !$hit) $greenScopes[] = $unit;
      unset($unchecked, $open);
    }
    if ($noProject) $withoutProject[] = ['room' => $scopeName, 'items' => $noProject];
    $own = $s['room'] ? $overrides[$scope] ?? null
      : implode("\n", array_filter([$overrides['general'] ?? null, ...array_map(fn($g) => $overrides[$g['key']] ?? null, $s['groups'])], fn($t) => trimmed($t) !== null));
    if (trimmed($own) !== null) $page['conclusion'] = js_trim($own);
    $rooms[] = $page;
  }

  foreach ($rooms as $i => &$page) $page['doors'] = $doors[$scopes[$i]['scope']] ?? [];
  unset($page);
  $rooms = array_values(array_filter($rooms, fn($r) => $r['dimensions'] || isset($r['conclusion']) || $r['surfaces'] || $r['windows'] || $r['doors'] || $r['outlets'] || $r['other']));

  foreach ($allRooms as $r) if (!isset($byScope[$r['id']])) $notChecked[] = ['room' => $names[$r['id']], 'item' => 'Цялото помещение', 'reason' => 'Въпросите за този вид помещение чакат одобрение'];
  if (!$context['hasPlan']) $notChecked[] = ['room' => GENERAL, 'item' => 'Сравнение на размери и брой с проекта', 'reason' => NOT_CHECKED_LABEL['no_plan']];
  else foreach ($withoutProject as $w) $notChecked[] = ['room' => $w['room'], 'item' => 'Сравнение с проекта: ' . implode(', ', $w['items']), 'reason' => 'Няма данни по проект'];

  // Order: red, yellow; then the order set by a person, then the order of the questionnaire.
  $scopeOrder = array_flip(['general', ...array_column($allRooms, 'id')]);
  $rank = fn(array $f) => [$f['severity'] === 'red' ? 0 : ($f['severity'] === 'yellow' ? 1 : 2), $f['sortOrder'], $scopeOrder[$f['scope']], $asked["{$f['scope']}|{$f['questionKey']}"] ?? 1_000_000];
  $inOrder = fn(array $x, array $y) => $rank($x) <=> $rank($y) ?: strcmp($x['dedupeKey'], $y['dedupeKey']);
  $rules = array_column($input['checklist']['rules'], null, 'key');
  $normOf = fn(?string $key) => ($r = $key ? $rules[$key] ?? null : null) && $r['confirmed'] && ($r['norm'] ?? '') !== '' && $r['norm'] !== 'ориентир' ? $r['norm'] : null;
  $ordered = $defects;
  usort($ordered, $inOrder);
  $findings = array_map(fn($f, $i) => [
    'number' => $i + 1, 'room' => $placeOf($f), 'title' => js_trim($f['title']), 'observed' => js_trim($f['observed']), 'measurement' => trimmed($f['measurement']),
    'recommendation' => js_trim($f['recommendation'] ?? ''), 'specialist' => trimmed($f['specialist']), 'due' => $f['due'],
    'severity' => $f['severity'], 'norm' => $normOf($f['ruleKey']), 'photos' => array_values(array_filter(array_map($photo, $f['photoIds']))),
  ], $ordered, array_keys($ordered));
  $info = array_filter($live, fn($f) => $f['severity'] === 'info' || $f['severity'] === 'green');
  usort($info, $inOrder);
  foreach ($info as $f) {
    [$title, $observed, $m] = [js_trim($f['title']), js_trim($f['observed']), trimmed($f['measurement'])];
    $body = $observed !== '' && $observed !== $title ? "$title: $observed" : $title;
    $notes[] = ['room' => $placeOf($f), 'text' => $m !== null && !str_contains($body, $m) ? "$body ($m)" : $body];
  }

  $planPhoto = $photo($b['planPhotoId']);
  $points = [];
  foreach ($ordered as $i => $f) if ($f['planX'] !== null && $f['planY'] !== null) $points[] = ['findingNumber' => $i + 1, 'x' => $f['planX'], 'y' => $f['planY']];
  $count = fn(string $level) => count(array_filter($findings, fn($f) => $f['severity'] === $level));
  $property = $b['property'];
  return [
    'schema' => 1,
    'number' => $b['number'], 'version' => $b['version'], 'versionReason' => trimmed($b['versionReason']), 'issuedAt' => iso($b['issuedAt']),
    'packageLevel' => $input['packageLevel'], 'packageName' => $b['packageName'],
    'property' => ['type' => $context['propertyType'], 'stage' => $context['stage'], 'construction' => $context['construction'], 'areaDm2' => $property['areaDm2'], 'floor' => $context['floor'], 'city' => $property['city'], 'district' => $property['district'], 'address' => $property['address']],
    'inspectedAt' => iso($b['inspectedAt']), 'engineerName' => $b['engineerName'], 'reviewerName' => $b['reviewerName'],
    'company' => array_map(fn($k) => $b['company'][$k], ['name' => 'name', 'uic' => 'uic', 'address' => 'address', 'phone' => 'phone', 'email' => 'email']),
    'counts' => ['red' => $count('red'), 'yellow' => $count('yellow'), 'green' => count($greenScopes)],
    'summary' => js_trim($b['summary'] ?? ''),
    'plan' => $planPhoto && $points ? ['photo' => $planPhoto, 'points' => $points] : null,
    'findings' => $findings, 'notes' => $notes, 'rooms' => $rooms, 'measurements' => $measurements, 'inventory' => $inventory, 'ok' => $ok, 'greenScopes' => $greenScopes, 'notChecked' => $notChecked,
    'outOfScope' => outOfScope($input, $asked),
    // The disclaimer always follows, so its first sentence is not printed twice.
    'texts' => ['scope' => js_trim(implode('', explode(explode('. ', NOT_A_CERTIFICATE)[0] . '.', $b['scopeText'], 2))), 'disclaimer' => NOT_A_CERTIFICATE],
  ];
}

/** Keys sorted at every level, so the hash does not depend on the order in which the database gives them back. */
function canonicalJson(mixed $v): string {
  if ($v instanceof \stdClass) { $v = (array) $v; if (!$v) return '{}'; }
  if (is_array($v) && array_is_list($v)) return '[' . implode(',', array_map(canonicalJson(...), $v)) . ']';
  if (is_array($v)) {
    ksort($v, SORT_STRING);
    return '{' . implode(',', array_map(fn($k, $x) => canonicalJson((string) $k) . ':' . canonicalJson($x), array_keys($v), $v)) . '}';
  }
  return json_encode($v, \HC\JSON_FLAGS | JSON_UNESCAPED_LINE_TERMINATORS);
}
