<?php
namespace HC\domain\rules;
use HC\domain\checklist\visibility\AnswerIndex;
use function HC\{arr, js_trim};
use function HC\domain\checklist\visibility\{visibleFields, visibleScopes};
use function HC\domain\rules\phrases\{labelHead, phraseForNo};
use function HC\domain\units\{formatArea, formatCentimetres, formatMetres};

/** Only this extra answer is a defect; any other („Свободно паркиране“) is information. */
const NEEDS_FURTHER_CHECK = 'Изисква допълнителна проверка';
/** DECISIONS D15: the level of this rule cannot be lowered. */
const LOCKED_RED_RULES = ['railing_height'];
const DIM_LABEL = ['length' => 'Дължина', 'width' => 'Широчина', 'height' => 'Височина'];
const WINDOW_PARAM = ['living' => 'living', 'kitchen_living' => 'living', 'bedroom' => 'bedroom', 'kitchen' => 'kitchen'];

function param(array $rule, string $name): int|float|null { return arr($rule['params'] ?? null)[$name] ?? null; }
function param_mm(array $rule, string $name): ?int { $p = param($rule, $name); return $p === null ? null : (int) round($p); }
function numberFact(?array $v): ?int { return ($v['t'] ?? null) === 'number' ? $v['fact'] : null; }
function lcFirst(string $s): string { return mb_strtolower(mb_substr($s, 0, 1)) . mb_substr($s, 1); }

/** Strict: exactly at the limit is fine. $title holds {} where the limit goes. */
function below(array $c, ?int $fact, string $title, string $what, string $name = 'minMm'): array {
  $min = param_mm($c['rule'], $name);
  if ($fact === null || $min === null || $fact >= $min) return [];
  $newOnly = is_array($c['rule']['severity']) && $c['input']['context']['stage'] === 'old' ? ' Той се отнася за нови сгради, затова тук е само информация.' : '';
  return [['title' => str_replace('{}', formatMetres($min), $title), 'observed' => "$what е " . formatMetres($fact) . '. Ориентирът е поне ' . formatMetres($min) . ".$newOnly", 'measurement' => formatMetres($fact)]];
}
/**
 * True when windows / floor < ratio, in integers. The checklist stores 1/6 and 1/7 as rounded decimals (0.1667, 0.1429);
 * a value that is 1/n rounded to four digits is read as exactly 1/n. Any other value is compared as ten-thousandths.
 */
function ratioBelow(int $windowMm2, int $floorMm2, float $ratio): bool {
  $scaled = (int) round($ratio * 10_000);
  if ($scaled <= 0) return false;
  $n = (int) round(10_000 / $scaled);
  return $n > 0 && (int) round(10_000 / $n) === $scaled ? $windowMm2 * $n < $floorMm2 : $windowMm2 * 10_000 < $floorMm2 * $scaled;
}
function mm2ToArea(int $mm2): string { return formatArea(intdiv($mm2 + 5_000, 10_000)); }

/** Rule key => function(ctx): drafts {title, observed, measurement?, severity?, entryId?}. ctx: item, value, room, rule, input, sibling(key), isAsked(key). */
function rules(): array {
  static $r;
  return $r ??= [
    'size_tolerance' => function (array $c): array {
      $tolerance = param($c['rule'], 'toleranceMm');
      if ($c['value']['t'] !== 'dimensions' || $tolerance === null) return [];
      [$facts, $projects] = [arr($c['value']['fact']), arr($c['value']['project'] ?? null)];
      $off = [];
      foreach (DIM_LABEL as $k => $label) {
        [$fact, $project] = [$facts[$k] ?? null, $projects[$k] ?? null];
        if ($fact !== null && $project !== null && abs($fact - $project) > $tolerance) $off[] = [$label, $fact, $project];
      }
      return !$off ? [] : [[
        'title' => 'Размер, различен от проекта',
        'observed' => implode(' ', array_map(fn($d) => "$d[0]: " . formatMetres($d[1]) . ' при ' . formatMetres($d[2]) . ' по проект, разлика ' . formatCentimetres(abs($d[1] - $d[2])) . '.', $off)),
        'measurement' => implode(', ', array_map(fn($d) => mb_strtolower($d[0]) . ' ' . formatMetres($d[1]) . ' (проект ' . formatMetres($d[2]) . ')', $off)),
      ]];
    },
    'count_mismatch' => function (array $c): array {
      if ($c['value']['t'] !== 'count') return [];
      $parts = arr($c['value']['split'] ?? null);
      $fact = $c['value']['fact'] ?? ($parts ? array_sum($parts) : null);
      $project = $c['value']['project'] ?? null;
      if ($fact === null || $project === null || $fact === $project) return [];
      $what = labelHead($c['item']['label']);
      $split = $parts ? ' (' . implode(', ', array_map(fn($k, $n) => "$k: $n", array_keys($parts), $parts)) . ')' : '';
      return [['title' => "$what: броят се различава от проекта", 'observed' => "$what: установени са $fact$split, по проект са $project.", 'measurement' => "$fact бр. (проект $project бр.)"]];
    },
    'area_tolerance' => function (array $c): array {
      $m2 = param($c['rule'], 'toleranceM2');
      $fact = numberFact($c['value']);
      $project = $c['value']['project'] ?? null;
      if ($fact === null || $project === null || $m2 === null) return [];
      $diff = abs($fact - $project);
      return $diff <= (int) round($m2 * 100) ? [] : [[
        'title' => 'Площта се различава от документа',
        'observed' => 'Измерената площ е ' . formatArea($fact) . ', по документ е ' . formatArea($project) . '. Разликата е ' . formatArea($diff) . '.',
        'measurement' => formatArea($fact) . ' (документ ' . formatArea($project) . ')',
      ]];
    },
    'min_height' => fn(array $c) => below($c, $c['value']['t'] === 'dimensions' ? arr($c['value']['fact'])['height'] ?? null : null, 'Светла височина под {}', 'Измерената светла височина'),
    'corridor_width' => fn(array $c) => below($c, numberFact($c['value']), 'Коридор, по-тесен от {}', 'Най-тясното измерено място'),
    'entry_width' => fn(array $c) => below($c, numberFact($c['value']), 'Входно преддверие, по-тясно от {}', 'Измерената ширина на входното преддверие'),
    'wc_axis' => fn(array $c) => below($c, numberFact($c['value']), 'Тоалетната чиния е на по-малко от {} от стената', 'Разстоянието от оста на чинията до най-близката стена'),
    'wc_front' => fn(array $c) => below($c, numberFact($c['value']), 'По-малко от {} свободно място пред чинията', 'Свободното място пред чинията'),
    'entry_door_min' => function (array $c): array {
      [$w, $h] = [param_mm($c['rule'], 'minWidthMm'), param_mm($c['rule'], 'minHeightMm')];
      if ($c['value']['t'] !== 'dimensions' || $w === null || $h === null) return [];
      $low = [];
      foreach ([['width', 'ширина', $w], ['height', 'височина', $h]] as [$k, $name, $min]) {
        $fact = arr($c['value']['fact'])[$k] ?? null;
        if ($fact !== null && $fact < $min) $low["$name " . formatMetres($fact)] = ' при ориентир ' . formatMetres($min);
      }
      return !$low ? [] : [[
        'title' => 'Светлият отвор на входната врата е под ориентира',
        'observed' => 'Измерено: ' . implode(', ', array_map(fn($a, $b) => $a . $b, array_keys($low), $low)) . '.', 'measurement' => implode(', ', array_keys($low)),
      ]];
    },
    'railing_height' => function (array $c): array {
      $high = $c['input']['context']['above20m'];
      return below($c, numberFact($c['value']), 'Парапет под {}', 'Измерената височина на парапета ' . ($high ? 'над кота 20 м' : 'до кота 20 м'), $high ? 'minMmAbove20m' : 'minMm');
    },
    'railing_gap' => function (array $c): array {
      $fact = numberFact($c['value']);
      $max = param_mm($c['rule'], 'maxMm');
      return $fact === null || $max === null || $fact <= $max ? [] : [[
        'title' => 'Отстояние в парапета над ' . formatCentimetres($max),
        'observed' => 'Измереното отстояние между вертикалните елементи е ' . formatCentimetres($fact) . '. Ориентирът е до ' . formatCentimetres($max) . '.',
        'measurement' => formatCentimetres($fact),
      ]];
    },
    /** Needs every window measured: a partial sum would report too little light. */
    'window_area_ratio' => function (array $c): array {
      $ratio = param($c['rule'], WINDOW_PARAM[$c['room']['kind'] ?? ''] ?? '');
      $size = $c['sibling']('room_size');
      $floorDims = ($size['t'] ?? null) === 'dimensions' ? arr($size['fact']) : [];
      if ($ratio === null || $c['value']['t'] !== 'repeater' || !$c['value']['entries'] || empty($floorDims['length']) || empty($floorDims['width'])) return [];
      $windows = 0;
      foreach ($c['value']['entries'] as $e) {
        [$w, $h] = array_map(fn($k) => numberFact(arr($e['fields'])[$k] ?? null), ['width', 'height']);
        if (!$w || !$h) return [];
        $windows += $w * $h;
      }
      $floor = $floorDims['length'] * $floorDims['width'];
      if (!ratioBelow($windows, $floor, $ratio)) return [];
      return [[
        'title' => 'Малка площ на прозорците спрямо пода',
        'observed' => 'Прозорците са общо ' . mm2ToArea($windows) . ' при под ' . mm2ToArea($floor) . '. Ориентирът е поне 1/' . (int) round(1 / $ratio) . ' от площта на пода.',
        'measurement' => 'прозорци ' . mm2ToArea($windows) . ', под ' . mm2ToArea($floor),
      ]];
    },
    /** Replaces the plain „Не“ finding, so one wet room gives one finding. Never lowers to nothing: no vent is at least yellow. */
    'no_vent_no_window' => function (array $c): array {
      if ($c['value']['t'] !== 'check' || $c['value']['v'] !== 'no') return [];
      [$title, $observed] = phraseForNo($c['item']['label']);
      $windows = $c['sibling']('window');
      $mild = $c['item']['severity'] ?? 'yellow';
      if (($windows['t'] ?? null) === 'repeater' && $windows['entries']) return [['title' => $title, 'observed' => "$observed Помещението има прозорец.", 'severity' => $mild]];
      // Unanswered is unknown, never "no window".
      if (!$windows || $windows['t'] === 'not_checked' || !$c['isAsked']('window')) return [['title' => $title, 'observed' => "$observed Не е проверено дали има прозорец.", 'severity' => $mild]];
      return [['title' => 'Мокро помещение без прозорец и без работеща вентилация', 'observed' => "$observed В помещението няма прозорец."]];
    },
    'bad_condition' => function (array $c): array {
      ['item' => $item, 'value' => $value, 'input' => $input] = $c;
      $bad = $input['checklist']['conditionScale'][0];
      if ($value['t'] === 'choice') return $value['v'] !== $bad ? [] : [['title' => "{$item['label']}: състояние „{$bad}“", 'observed' => "Състоянието е отбелязано като „{$bad}“ (" . mb_strtolower($item['label']) . ').']];
      if ($value['t'] !== 'repeater') return [];
      $out = [];
      foreach ($value['entries'] as $n => $e) {
        $fields = arr($e['fields']);
        $off = array_filter(visibleFields($item, $fields, $input), fn($f) => ($fields[$f['key']]['t'] ?? null) === 'choice' && $fields[$f['key']]['v'] === $bad);
        if (!$off) continue;
        $name = entryName($item, $fields, $n, $input);
        $out[] = ['entryId' => $e['id'], 'title' => "$name: състояние „{$bad}“", 'observed' => "$name. Отбелязано като „{$bad}“: " . implode(', ', array_map(fn($f) => mb_strtolower($f['label']), $off)) . '.'];
      }
      return $out;
    },
    'reading_problem' => function (array $c): array {
      ['item' => $item, 'value' => $value, 'input' => $input] = $c;
      if ($value['t'] !== 'repeater') return [];
      $out = [];
      foreach ($value['entries'] as $e) {
        $shown = array_intersect_key(arr($e['fields']), array_flip(array_column(visibleFields($item, $e['fields'], $input), 'key')));
        $text = fn(string $k) => in_array($shown[$k]['t'] ?? null, ['text', 'choice'], true) ? js_trim($shown[$k]['v']) : '';
        if (($shown['problem']['t'] ?? null) !== 'yesno' || !$shown['problem']['v']) continue;
        $reading = implode(' ', array_filter([$text('value'), $text('unit')], fn($s) => $s !== ''));
        $where = $text('place');
        $observed = ($where !== '' ? "$where: " : '') . ($reading !== '' ? "показание $reading, " : '') . 'отбелязано от инженера като проблем.';
        $out[] = [
          'entryId' => $e['id'], 'title' => ($text('device') ?: 'Измерване с уред') . ': показанието сочи проблем',
          'observed' => mb_strtoupper(mb_substr($observed, 0, 1)) . mb_substr($observed, 1), 'measurement' => $reading !== '' ? $reading : null,
        ];
      }
      return $out;
    },
  ];
}
/** „Врата 2 (Спалня 1)“, „Прозорец / балконска врата 1 (1,20 × 1,40 м)“ */
function entryName(array $item, array $fields, int $index, array $input): string {
  $target = in_array($fields['to']['t'] ?? null, ['choice', 'text'], true) ? $fields['to']['v'] : '';
  [$w, $h] = [numberFact($fields['width'] ?? null), numberFact($fields['height'] ?? null)];
  if ($target !== '') $extra = array_column($input['rooms'], 'name', 'id')[$target] ?? ($target === 'general' || preg_match('/^[0-9a-f-]{36}$/D', $target) ? null : $target);
  else $extra = $w && $h ? str_replace(' м', '', formatMetres($w)) . ' × ' . formatMetres($h) : null;
  return "{$item['label']} " . ($index + 1) . ($extra ? " ($extra)" : '');
}

/**
 * Pure: (answers, property, parameters) -> suggested findings, in the order of the questionnaire. Looks only at visible questions.
 * @return array<array{dedupeKey:string,scope:string,questionKey:string,ruleKey:?string,entryId:?string,source:string,title:string,observed:string,measurement:?string,severity:string,norm:?string}>
 */
function suggestFindings(array $input): array {
  $index = new AnswerIndex($input['answers']);
  $defs = array_column($input['checklist']['rules'], null, 'key');
  $out = [];
  foreach (visibleScopes($input) as ['scope' => $scope, 'room' => $room, 'groups' => $groups]) {
    $items = array_merge(...array_column($groups, 'items'));
    $asked = array_flip(array_column($items, 'key'));
    $skip = $room ? arr($input['checklist']['rooms'])[$room['kind']]['skip'] ?? [] : [];
    foreach ($items as $item) {
      $value = $index->value($scope, $item['key']);
      if (!$value || $value['t'] === 'na' || $value['t'] === 'not_checked' || ($item['affectsFindings'] ?? null) === false || !empty($item['internal'])) continue;
      $applied = array_filter($item['rules'] ?? [], fn($k) => isset($defs[$k], rules()[$k]) && !in_array($k, $skip, true));

      if ($value['t'] === 'check' && !($value['v'] === 'no' && in_array('no_vent_no_window', $applied, true)) && ($f = fromCheck($item, $value['v'])))
        $out[] = answerFinding($scope, $item['key'], $item['key'], null, $f);
      if ($value['t'] === 'repeater')
        foreach ($value['entries'] as $n => $e) {
          $fields = arr($e['fields']);
          foreach (visibleFields($item, $fields, $input) as $field)
            if (($fields[$field['key']]['t'] ?? null) === 'check' && ($f = fromCheck($field, $fields[$field['key']]['v'])))
              $out[] = answerFinding($scope, $item['key'], "{$item['key']}.{$field['key']}", $e['id'], ['observed' => entryName($item, $fields, $n, $input) . ': ' . lcFirst($f['observed'])] + $f);
        }
      foreach ($applied as $key) {
        $rule = $defs[$key];
        $drafts = rules()[$key]([
          'item' => $item, 'value' => $value, 'room' => $room, 'rule' => $rule, 'input' => $input,
          'sibling' => fn(string $k) => isset($asked[$k]) ? $index->value($scope, $k) : null, 'isAsked' => fn(string $k) => isset($asked[$k]),
        ]);
        foreach ($drafts as $d) {
          $entryId = $d['entryId'] ?? null;
          $out[] = [
            'dedupeKey' => "$scope|{$item['key']}|$key" . ($entryId ? "|$entryId" : ''), 'scope' => $scope, 'questionKey' => $item['key'], 'ruleKey' => $key, 'entryId' => $entryId, 'source' => 'rule',
            'title' => $d['title'], 'observed' => $d['observed'], 'measurement' => $d['measurement'] ?? null,
            'severity' => $d['severity'] ?? (is_string($rule['severity']) ? $rule['severity'] : $rule['severity'][$input['context']['stage']]),
            'norm' => $rule['confirmed'] ? $rule['norm'] ?? null : null,
          ];
        }
      }
    }
  }
  return $out;
}
/** {title, observed, severity} or null */
function fromCheck(array $item, string $v): ?array {
  if ($v === 'yes') return null;
  if ($v === 'extra') {
    $extra = $item['extraAnswer'] ?? '';
    return $extra === '' ? null : [
      'title' => labelHead($item['label']) . ': ' . lcFirst($extra), 'observed' => "Отбелязано при огледа: „{$extra}“.", 'severity' => $extra === NEEDS_FURTHER_CHECK ? 'yellow' : 'info',
    ];
  }
  [$title, $observed] = phraseForNo($item['label']);
  return ['title' => $title, 'observed' => $observed, 'severity' => ($item['onNo'] ?? null) === 'finding' ? $item['severity'] ?? 'yellow' : 'info'];
}
/** $path is the question key, or question.field inside a repeater row; it keeps two failed fields of one row apart. */
function answerFinding(string $scope, string $questionKey, string $path, ?string $entryId, array $f): array {
  return [
    'dedupeKey' => "$scope|$path|answer" . ($entryId ? "|$entryId" : ''), 'scope' => $scope, 'questionKey' => $questionKey, 'ruleKey' => null, 'entryId' => $entryId, 'source' => 'answer',
    'title' => $f['title'], 'observed' => $f['observed'], 'measurement' => null, 'severity' => $f['severity'], 'norm' => null,
  ];
}
