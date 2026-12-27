<?php
namespace HC\server\messaging\templates;
use const HC\domain\messages\TEMPLATES as ALL;

/** {линк} is replaced only while sending; message_log keeps LINK_MARK instead. */
const LINK_MARK = '[личен линк]';
const TEMPLATES = ALL;
const TOKEN = '/\{[\p{L}_]+\}/u';
/** Tokens typed by an admin that this template does not know (they would be printed as they are). */
function unknownPlaceholders(string $name, string $text): array {
  preg_match_all(TOKEN, $text, $m);
  return array_values(array_diff(array_unique($m[0]), TEMPLATES[$name]['placeholders'] ?? []));
}
/** One pass, so a value that looks like a token is never expanded. */
function fill(string $text, array|\stdClass $values): string {
  $v = (array) $values;
  return preg_replace_callback(TOKEN, fn($t) => $v[$t[0]] ?? $t[0], $text);
}
