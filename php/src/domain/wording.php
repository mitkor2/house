<?php
namespace HC\domain\wording;

/** Words the company must never use about itself or a report (CLAUDE.md). */
const FORBIDDEN = ['сертифициран', 'гарантираме', 'патентован'];
function forbiddenWord(string $text): ?string {
  $t = mb_strtolower($text);
  foreach (FORBIDDEN as $w) if (str_contains($t, $w)) return $w;
  return null;
}
