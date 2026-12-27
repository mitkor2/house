<?php
namespace HC\domain\site;
use function HC\domain\units\{formatArea, formatEuro};

const DAYS = ['понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота', 'неделя'];
/** Regions are stored in lower case: "елин пелин" -> "Елин Пелин", "софийска област" -> "Софийска област". */
function placeName(string $s): string { return preg_replace_callback('/(^|[\s\p{Z}])(?!област)\p{L}/u', fn($m) => mb_strtoupper($m[0]), $s); }
/** [1..6] -> "от понеделник до събота" */
function formatDays(array $days): string {
  $d = array_values(array_unique($days));
  sort($d);
  if (!$d) return '';
  $run = $d[count($d) - 1] - $d[0] === count($d) - 1;
  return $run && count($d) > 2 ? 'от ' . DAYS[$d[0] - 1] . ' до ' . DAYS[$d[count($d) - 1] - 1] : implode(', ', array_map(fn($x) => DAYS[$x - 1], $d));
}
/** +359884547882 -> "+359 884 547 882" */
function internationalPhone(string $e164): string { return preg_replace('/^(\+359)(\d{3})(\d{3})(\d{3})$/D', '$1 $2 $3 $4', $e164); }

/** @param array $t {propertyType, areaOverDm2, areaUpToDm2} */
function tierLabel(array $t): string {
  $type = $t['propertyType'] === 'house' ? 'Къща' : 'Апартамент';
  [$over, $upTo] = [$t['areaOverDm2'] ?? null, $t['areaUpToDm2'] ?? null];
  if ($over !== null && $upTo !== null) return "$type над " . formatArea($over) . ' до ' . formatArea($upTo);
  if ($over !== null) return "$type над " . formatArea($over);
  return $upTo !== null ? "$type до " . formatArea($upTo) : $type;
}
/** "От 180 €" when prices differ, "180 €" when there is one, null = "По запитване". */
function fromPrice(array $tiers): ?string {
  if (!$tiers) return null;
  $all = array_column($tiers, 'grossCents');
  return min($all) === max($all) ? formatEuro($all[0]) : 'От ' . formatEuro(min($all));
}
/** "20%" from 2000 */
function formatRate(int $bp): string { return str_replace('.', ',', (string) ($bp / 100)) . '%'; }
