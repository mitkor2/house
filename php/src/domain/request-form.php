<?php
namespace HC\domain\request_form;
use HC\V;
use function HC\domain\phone\normalizePhone;

/** Same rules as src/domain/request-form.ts; the browser runs those, the server never trusts them. */
const CONSENT_VERSION = 'draft-2026-12-26';
/** Stored instead of a consent version when somebody of the team wrote the request down during a call. */
const BY_PHONE = 'phone';

/** Who to call and about what. Everything else is asked in the call. */
function contact(): array {
  $str = fn(int $max) => V::str()->trim()->max($max, "Най-много $max знака.");
  return [
    'name' => $str(120)->min(2, 'Напишете име.')
      // The name is repeated in our e-mails, so it must not carry somebody's address.
      ->refine(fn($v) => !preg_match('~[/\\\\<>@]|www\.|[a-z0-9-]{3,}\.[a-z]{2,}~i', $v), 'Напишете само име, без адреси.'),
    'phone' => $str(40)->refine(fn($v) => (bool) normalizePhone($v), 'Проверете телефона, например 0888 123 456.'),
    'note' => $str(2000)->def(''),
  ];
}
function callRequestSchema(): V { static $s; return $s ??= V::obj(contact()); }
function siteRequestSchema(): V {
  static $s;
  return $s ??= V::obj(contact() + [
    'consent' => V::bool()->refine(fn($v) => $v, 'Нужно е съгласие, за да се свържем с Вас.'),
    // The package whose button was pressed, if any; an unknown one is dropped by the server.
    'package' => V::str()->max(40)->def(''),
    // Code of the partner whose link was opened.
    'ref' => V::str()->trim()->max(60)->def(''),
    // Honeypot: invisible to people.
    'extra' => V::str()->max(2000)->def(''),
  ]);
}

/** "гр. София" -> "софия" */
function normalizePlace(string $s): string {
  $v = trim(preg_replace(['/[„“"\'.,]/u', '/[\s\p{Z}]+/u'], ' ', mb_strtolower($s)));
  $v = preg_replace('/^(гр|град|с|село|община|общ|обл)\s+/u', '', $v);
  return ['sofia' => 'софия', 'pernik' => 'перник', 'samokov' => 'самоков', 'bankya' => 'банкя'][$v] ?? $v;
}
/** "Лозен, Софийска област" is inside when any part is a listed region. */
function inRegion(string $city, array $regions): bool {
  $known = array_map(normalizePlace(...), $regions);
  if (in_array(normalizePlace($city), $known, true)) return true;
  foreach (preg_split('/[,;(]/', $city) as $p) if (in_array(normalizePlace(preg_replace('/\)/', '', $p, 1)), $known, true)) return true;
  return false;
}
