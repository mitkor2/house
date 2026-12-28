<?php
namespace HC\domain\report\view;
use function HC\{date_utc, js_trim};
use function HC\domain\time\formatDate;
use function HC\domain\units\formatArea;
use const HC\domain\labels\{CONSTRUCTION_LABEL, DUE_LABEL, PROPERTY_LABEL, SEVERITY_LABEL, STAGE_LABEL};

/** Wording and grouping shared by the PDF and the Word file; the web page uses src/domain/report/view.ts with the same texts. */
const TO_FILL = 'за попълване';
const reportTitle = 'Доклад от технически оглед';
const NO_DUE = 'Без определен срок';
const GREEN_MEANING = 'Зелено броим проверените помещения и раздели без червена или жълта констатация. Раздел с нещо непроверено не е зелен.';
const INVENTORY_HEAD = ['Помещение', 'Предмет', 'Брой', 'Монтаж', 'Състояние', 'Работи', 'Бележка'];
const NOTES_INTRO = 'Отбелязано от инженера, без да е оценено като червено или жълто.';
/** Printed on every page of a copy made before the approval. */
const DRAFT_NOTE = 'Чернова, не е одобрена';
const NO_RECOMMENDATION = 'липсва препоръка';
const NO_FINDINGS = 'Няма констатации с ниво Червено или Жълто.';

function orToFill(string $s): string { return js_trim($s) ?: TO_FILL; }
function isShort(array $s): bool { return $s['packageLevel'] === 'basic'; }
function reportSubtitle(array $s): string { return "{$s['packageName']} проверка на " . ($s['property']['type'] === 'house' ? 'къща' : 'апартамент') . ' преди покупка'; }
/** "HC-2026-0001" or "HC-2026-0001 v2" */
function reportLabel(array $s): string { return $s['version'] > 1 ? "{$s['number']} v{$s['version']}" : $s['number']; }
/** File name of a downloaded copy. */
function fileName(array $s, string $ext, bool $draft = false): string { return 'House-Check-' . preg_replace('/ /', '-', reportLabel($s), 1) . ($draft ? '-чернова' : '') . ".$ext"; }

/** @return list<array{0:string,1:string}> */
function facts(array $s): array {
  $p = $s['property'];
  $c = $p['construction'] && $p['construction'] !== 'unknown' ? CONSTRUCTION_LABEL[$p['construction']] : null;
  if ($c !== null && !str_starts_with($c, 'ЕПК')) $c = mb_strtolower(mb_substr($c, 0, 1)) . mb_substr($c, 1);
  $rows = [
    ['Номер', reportLabel($s)],
    ['Пакет', $s['packageName']],
    ['Имот', implode(', ', array_filter([PROPERTY_LABEL[$p['type']], mb_strtolower(STAGE_LABEL[$p['stage']]), $c, $p['floor'] !== null && $p['type'] === 'apartment' ? "етаж {$p['floor']}" : null], fn($x) => $x !== null && $x !== ''))],
    ['Площ', $p['areaDm2'] !== null ? formatArea($p['areaDm2']) : null],
    ['Адрес', implode(', ', array_filter([$p['city'], $p['district'], $p['address']], fn($x) => js_trim($x ?? '') !== ''))],
    ['Дата на огледа', formatDate(date_utc($s['inspectedAt']))],
    ['Извършил огледа', $s['engineerName']],
    ['Издаден на', formatDate(date_utc($s['issuedAt']))],
    ['Причина за новата версия', $s['version'] > 1 ? $s['versionReason'] : null],
  ];
  return array_values(array_filter($rows, fn($r) => $r[1] !== null && $r[1] !== ''));
}
/** @return list<array{due:string,findings:array}> */
function firstSteps(array $s): array {
  $out = [];
  foreach ([...array_keys(DUE_LABEL), null] as $due) {
    $f = array_values(array_filter($s['findings'], fn($f) => $f['due'] === $due && $f['recommendation'] !== ''));
    if ($f) $out[] = ['due' => $due ? DUE_LABEL[$due] : NO_DUE, 'findings' => $f];
  }
  return $out;
}
/** @return list<array{room:string,rows:array}> */
function byRoom(array $rows): array {
  $m = [];
  foreach ($rows as $r) $m[$r['room']][] = $r;
  return array_map(fn($room, $list) => ['room' => (string) $room, 'rows' => $list], array_keys($m), $m);
}
/** One line per room and reason instead of dozens of rows. */
function notCheckedGroups(array $s): array {
  return array_map(function ($g) {
    $m = [];
    foreach ($g['rows'] as $r) $m[$r['reason']][] = $r['item'];
    return ['room' => $g['room'], 'reasons' => array_map(fn($reason, $items) => ['reason' => (string) $reason, 'items' => $items], array_keys($m), $m)];
  }, byRoom($s['notChecked']));
}
/** Label/value rows of one room in the full report. */
function roomRows(array $r): array {
  $list = fn(string $label, array $items) => array_map(fn($i, $v) => [count($items) > 1 ? $label . ' ' . ($i + 1) : $label, $v], array_keys($items), $items);
  $pairs = fn(array $rows) => array_map(fn($o) => [$o['label'], $o['value']], $rows);
  return [
    ...($r['dimensions'] ? [['Размери', $r['dimensions']]] : []), ...($r['area'] ? [['Площ по измереното', $r['area']]] : []),
    ...$pairs($r['surfaces']), ...$list('Прозорец', $r['windows']), ...$list('Врата', $r['doors']), ...$pairs($r['outlets']), ...$pairs($r['other']),
  ];
}
function surface(array $r, string $label): string { foreach ($r['surfaces'] as $x) if ($x['label'] === $label) return $x['value']; return '–'; }
function severityWord(string $s): string { return SEVERITY_LABEL[$s]; }
/** Unmarked is never printed as „Не“. */
function problemWord(?bool $problem): string { return $problem === null ? 'Не е отбелязано' : ($problem ? 'Да' : 'Не'); }
function inventoryRow(array $i): array { return [$i['room'], $i['name'], $i['qty'] !== null ? (string) $i['qty'] : '–', $i['mount'] ?? '–', $i['condition'] ?? '–', $i['works'] ?? '–', $i['note'] ?? '']; }
function companyRows(array $s): array {
  $c = $s['company'];
  return [['Фирма', orToFill($c['name'])], ['ЕИК', orToFill($c['uic'])], ['Адрес', orToFill($c['address'])], ['Телефон', orToFill($c['phone'])], ['Имейл', orToFill($c['email'])]];
}
/** The same remark in several rooms is printed once. */
function noteRows(array $s): array {
  $m = [];
  foreach ($s['notes'] as $n) $m[$n['text']][] = $n['room'];
  return array_map(fn($text, $rooms) => [implode(', ', array_unique($rooms)), (string) $text], array_keys($m), $m);
}
/** Every picture printed in the report, once. */
function photosOf(array $s): array {
  $all = [...($s['plan'] ? [$s['plan']['photo']] : []), ...array_merge(...array_column($s['findings'], 'photos')), ...array_filter(array_column($s['measurements'], 'photo'))];
  return array_values(array_column($all, null, 'id'));
}
