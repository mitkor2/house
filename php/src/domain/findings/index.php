<?php
namespace HC\domain\findings;
use function HC\arr;
use function HC\domain\checklist\types\numberUnit;
use function HC\domain\units\{formatArea, formatCentimetres, formatMetres};
use const HC\domain\labels\NOT_CHECKED_LABEL;

const ORDER = ['red' => 0, 'yellow' => 1, 'green' => 2, 'info' => 3];
/** Red first, then yellow; inside a level in the order of the questionnaire. */
function sortFindings(array $list): array {
  usort($list, fn($a, $b) => [ORDER[$a['severity']], $a['sortOrder'], $a['id']] <=> [ORDER[$b['severity']], $b['sortOrder'], $b['id']]);
  return $list;
}
/** Words the company never puts in front of a client (CLAUDE.md). */
const FORBIDDEN_WORDS = '/(?<!\p{L})(сертифициран\p{L}*|гарантираме|патентован\p{L}*)/iu';

const ABBREVIATION = '/(?:^|[\s(„"])(?:ул|гр|с|бул|кв|ж\.к|жк|инж|арх|бл|вх|ет|ап|т|чл|ал|напр|др|бр|пл)\.$/iuD';
/** Sentences as a reader counts them; „2,51 м“, „кв.м“ and „инж. Петров“ do not end one. */
function countSentences(string $text): int {
  $n = 0;
  foreach (preg_split('/\n+/', $text) as $line) {
    if (!preg_match('/[\p{L}\d]/u', $line)) continue;
    $n++;
    preg_match_all('/[.!?…]+[”“")]*\s+(?=[„"(]?[\p{Lu}\d])/u', $line, $m, PREG_OFFSET_CAPTURE);
    foreach ($m[0] as [$end, $at]) if (!preg_match(ABBREVIATION, substr($line, 0, $at) . mb_substr($end, 0, 1))) $n++;
  }
  return $n;
}
const SUMMARY_MAX_SENTENCES = 3;

/** An answer as staff read it. */
function formatAnswer(array $item, ?array $v, array $rooms = []): string {
  if (!$v) return 'Без отговор';
  $unit = fn(int $n) => match (numberUnit($item)) { 'm' => formatMetres($n), 'cm' => formatCentimetres($n), 'm2' => formatArea($n) };
  $pair = fn(?string $fact, ?string $project) => ($fact ?? 'не е въведено') . ($project !== null ? ", по проект $project" : '');
  $project = $v['project'] ?? null;
  switch ($v['t']) {
    case 'na': return 'Неприложимо';
    case 'not_checked': return 'Не е проверено: ' . mb_strtolower(NOT_CHECKED_LABEL[$v['reason']]) . (($v['detail'] ?? '') !== '' ? " ({$v['detail']})" : '');
    case 'check': return $v['v'] === 'yes' ? 'Да' : ($v['v'] === 'no' ? 'Не' : $item['extraAnswer'] ?? 'Друго');
    case 'count':
      $split = arr($v['split'] ?? null);
      $total = $v['fact'] ?? ($split ? array_sum($split) : null);
      return $pair($total === null ? null : $total . ($split ? ' (' . implode(', ', array_map(fn($k, $n) => "$k: $n", array_keys($split), $split)) . ')' : ''), $project === null ? null : (string) $project);
    case 'number': return $pair($v['fact'] === null ? null : $unit($v['fact']), $project === null ? null : $unit($project));
    case 'dimensions':
      $dims = function (mixed $d) use ($item): ?string {
        $parts = array_map(fn($k) => ($n = arr($d)[$k] ?? null) === null ? null : formatMetres($n), $item['type'] === 'dimensions2' ? ['width', 'height'] : ['length', 'width', 'height']);
        return array_filter($parts) ? implode(' × ', array_map(fn($p) => $p ?? '?', $parts)) : null;
      };
      return $pair($dims($v['fact']), $dims($project));
    case 'choice': case 'text': return array_column($rooms, 'name', 'id')[$v['v']] ?? $v['v'];
    case 'multi': return implode(', ', $v['v']) ?: 'Нищо не е избрано';
    case 'yesno': return $v['v'] ? 'Да' : 'Не';
    case 'photo': return 'Снимка';
    case 'repeater':
      return implode("\n", array_map(function ($n, $e) use ($item, $rooms) {
        $f = arr($e['fields']);
        return ($n + 1) . '. ' . implode('; ', array_map(fn($x) => "{$x['label']}: " . formatAnswer($x, $f[$x['key']], $rooms), array_filter($item['fields'] ?? [], fn($x) => isset($f[$x['key']]))));
      }, array_keys($v['entries']), $v['entries'])) ?: 'Няма';
  }
}
