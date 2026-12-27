<?php
namespace HC\server\ai\suggest;
use function HC\js_trim;
use function HC\server\settings\getSetting;
use const HC\domain\labels\SEVERITY_LABEL;

/**
 * Optional smoother wording for a finding: src/server/ai/suggest.ts. Off by default and without a provider: nothing here opens a connection.
 * PCRE with /u counts Cyrillic letters as \w and \b, JavaScript does not, so the ASCII meaning is written out.
 */
const PATTERNS = [
  '/[\p{L}0-9._%+-]+@[\p{L}0-9.-]+\.\p{L}{2,}/iu' => '[имейл]',
  '/(?:https?:\/\/|www\.)\S+/iu' => '[връзка]',
  // Seven or more digits, however spaced: phones and document numbers. Measurements are shorter.
  '/(?:\+|(?<![A-Za-z0-9_]))[0-9](?:[\s().-]?[0-9]){6,}/u' => '[номер]',
  '/(?<!\p{L})(?:ул|бул|ж\.\s?к|жк|кв)\.?\s*[„"]?\p{Lu}[\p{L}0-9-]*(?:\s+\p{Lu}[\p{L}-]*)*[“"]?(?:\s*№?\s*[0-9]+\p{L}?)?/u' => '[адрес]',
];
/** `identifying` holds every known name, phone and address of the request; whole values and their words are removed. */
function buildSuggestionPayload(array $f, array $identifying): array {
  $known = [];
  foreach ($identifying as $v) if (js_trim($v ?? '') !== '') array_push($known, js_trim($v), ...preg_split('/[\s,„“"]+/u', js_trim($v)));
  $known = array_filter(array_unique($known), fn($w) => \HC\js_len($w) >= 3);
  usort($known, fn($a, $b) => \HC\js_len($b) <=> \HC\js_len($a));
  $clean = function (?string $s) use ($known): ?string {
    if ($s === null || $s === '') return $s;
    foreach ($known as $w) $s = preg_replace('/(?<![\p{L}0-9])' . preg_quote($w, '/') . '(?![\p{L}0-9])/iu', '[скрито]', $s);
    return preg_replace(array_keys(PATTERNS), array_values(PATTERNS), $s);
  };
  return ['title' => $clean($f['title']), 'observed' => $clean($f['observed']), 'measurement' => $clean($f['measurement']), 'level' => SEVERITY_LABEL[$f['severity']], 'note' => $clean($f['note'])];
}
/** No provider is chosen (DECISIONS). When one is, it is called from here. */
function suggestText(array $payload): array {
  if (!getSetting('aiSuggestions')) return ['status' => 'off', 'message' => 'Предложенията от AI са изключени.'];
  return ['status' => 'not_configured', 'message' => 'Помощта от AI не е настроена: няма избран доставчик.'];
}
