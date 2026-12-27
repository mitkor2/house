<?php
namespace HC\domain\request_form;
use HC\{Invalid, V};
use function HC\{obj, js_len};
use function HC\domain\phone\normalizePhone;
use function HC\domain\units\parseArea;

/** Same rules as src/domain/request-form.ts; the browser runs those, the server never trusts them. */
const CONSENT_VERSION = 'draft-2026-12-26';
const HOUR_NOT_RESERVED = 'Ще Ви се обадим, за да уточним точния час. Часът не е запазен, докато не го потвърдим.';
const CALL_TIMES = ['По всяко време', 'Сутрин', 'Обед', 'Следобед'];
const EMPTY_DRAFT = [
  'package' => '', 'propertyType' => '', 'city' => '', 'district' => '', 'address' => '', 'area' => '', 'floor' => '', 'stage' => '', 'construction' => '', 'rooms' => '', 'listingUrl' => '',
  'asap' => false, 'slots' => [['date' => '', 'part' => '']], 'signingDeadline' => '', 'accessBy' => '',
  'name' => '', 'phone' => '', 'email' => '', 'callTime' => '', 'contactRole' => 'buyer', 'note' => '', 'consent' => false,
];

/** Every field is a string while it is being typed; '' = not answered yet. */
function draftShape(): array {
  static $s;
  $opt = fn(string ...$v) => V::enum([...$v, '']);
  $str = fn(int $max) => V::str()->trim()->max($max, "Най-много $max знака.");
  return $s ??= [
    'package' => $opt('basic', 'detailed', 'full', 'unsure'),
    'propertyType' => $opt('apartment', 'house'),
    'city' => $str(80), 'district' => $str(80), 'address' => $str(200), 'area' => $str(12), 'floor' => $str(4),
    'stage' => $opt('old', 'new'),
    'construction' => $opt('panel', 'epk', 'brick', 'monolith', 'wood_beam', 'unknown'),
    'rooms' => $str(3), 'listingUrl' => $str(500), 'asap' => V::bool(),
    'slots' => V::arr(V::obj(['date' => $str(10), 'part' => $opt('morning', 'noon', 'afternoon')]), 3),
    'signingDeadline' => $str(10), 'accessBy' => $opt('client', 'broker', 'owner'),
    'name' => $str(120), 'phone' => $str(40), 'email' => $str(200),
    'callTime' => $opt(...CALL_TIMES), 'contactRole' => $opt('buyer', 'broker', 'agency', 'credit_consultant', 'other'),
    'note' => $str(2000), 'consent' => V::bool(),
  ];
}
function draftSchema(): V { static $s; return $s ??= V::obj(draftShape()); }

/** ISO weekday of a real calendar date, else null. */
function weekday(string $date): ?int {
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $date, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) return null;
  return (int) (new \DateTimeImmutable($date, \HC\utc()))->format('N');
}
function addYear(string $date): string { return (int) substr($date, 0, 4) + 1 . substr($date, 4); }
function isSofiaCity(string $city): bool { return normalizePlace($city) === 'софия'; }
/** Whole number typed by a person, inside the given bounds. */
function whole(string $s, int $min, int $max): ?int { return preg_match('/^-?\d+$/D', $s) && (int) $s >= $min && (int) $s <= $max ? (int) $s : null; }

/** Problems of one step (0..3): the first message per field. $f = {today: Sofia YYYY-MM-DD, workingDays: 1 = Monday .. 7 = Sunday} */
function check(int $step, array $d, array $f): array {
  $out = [];
  $bad = function (string $k, string $m) use (&$out) { $out[$k] ??= $m; };
  if ($step === 0) {
    if (!$d['package']) $bad('package', 'Изберете пакет или „Не съм сигурен“.');
  } elseif ($step === 1) {
    if (!$d['propertyType']) $bad('propertyType', 'Изберете вид имот.');
    if (js_len($d['city']) < 2) $bad('city', 'Напишете град или село.');
    if ($d['district'] === '' && isSofiaCity($d['city'])) $bad('district', 'Напишете квартал.');
    $area = parseArea($d['area']);
    if ($area === null || $area < 1000 || $area > 500_000) $bad('area', 'Напишете площ между 10 и 5000 кв.м.');
    if ($d['propertyType'] !== 'house' && whole($d['floor'], -3, 60) === null) $bad('floor', 'Напишете етаж с число. Партер е 0.');
    if (!$d['stage']) $bad('stage', 'Изберете старо или ново строителство.');
    if (!$d['construction']) $bad('construction', 'Изберете конструкция или „Не знам“.');
    if (whole($d['rooms'], 1, 50) === null) $bad('rooms', 'Напишете брой стаи с число.');
    if ($d['listingUrl'] !== '' && !preg_match('~^https?://[^\s\p{Z}/.]+\.[^\s\p{Z}]+$~iuD', $d['listingUrl'])) $bad('listingUrl', 'Поставете целия адрес, започва с https://');
  } elseif ($step === 2) {
    if (!$d['asap']) {
      if (!$d['slots']) $bad('slots.0.date', 'Изберете поне един удобен ден или „Възможно най-скоро“.');
      foreach ($d['slots'] as $i => $s) {
        $day = weekday($s['date']);
        if ($day === null) $bad("slots.$i.date", 'Изберете дата.');
        elseif ($s['date'] < $f['today']) $bad("slots.$i.date", 'Датата е минала.');
        elseif ($s['date'] > addYear($f['today'])) $bad("slots.$i.date", 'Датата е твърде далеч.');
        elseif (!in_array($day, $f['workingDays'], true)) $bad("slots.$i.date", 'Не работим в този ден. Изберете друг.');
        elseif (array_search($s, $d['slots'], true) !== $i) $bad("slots.$i.date", 'Този интервал вече е избран.');
        if (!$s['part']) $bad("slots.$i.part", 'Изберете част от деня.');
      }
    }
    if ($d['signingDeadline'] !== '') {
      if (weekday($d['signingDeadline']) === null) $bad('signingDeadline', 'Проверете датата.');
      elseif ($d['signingDeadline'] < $f['today']) $bad('signingDeadline', 'Датата е минала.');
    }
    if (!$d['accessBy']) $bad('accessBy', 'Изберете кой ще отвори имота.');
  } else {
    if (js_len($d['name']) < 2) $bad('name', 'Напишете име.');
    // The name is repeated in our e-mails, so it must not carry somebody's address.
    elseif (preg_match('~[/\\\\<>@]|www\.|[a-z0-9-]{3,}\.[a-z]{2,}~i', $d['name'])) $bad('name', 'Напишете само име, без адреси.');
    if (!normalizePhone($d['phone'])) $bad('phone', 'Проверете телефона, например 0888 123 456.');
    if ($d['email'] !== '' && !V::safe(V::email(), $d['email'])[0]) $bad('email', 'Проверете имейла.');
    if (!$d['contactRole']) $bad('contactRole', 'Изберете роля.');
    if (!$d['consent']) $bad('consent', 'Нужно е съгласие, за да се свържем с Вас.');
  }
  return $out;
}
/** @return array|\stdClass keyed by field path */
function stepErrors(int $step, array $draft, array $facts): array|\stdClass {
  [$ok, $d] = V::safe(draftSchema(), $draft);
  return obj(check($step, $ok ? $d : $draft, $facts));
}
/** First step with a problem, or 4 when everything is filled in. */
function firstInvalidStep(array $draft, array $facts): int {
  for ($i = 0; $i < 4; $i++) if (stepErrors($i, $draft, $facts) != new \stdClass) return $i;
  return 4;
}
function stepOfField(string $path): int {
  return match (explode('.', $path)[0]) {
    'package' => 0,
    'propertyType', 'city', 'district', 'address', 'area', 'floor', 'stage', 'construction', 'rooms', 'listingUrl' => 1,
    'asap', 'slots', 'signingDeadline', 'accessBy' => 2,
    default => 3,
  };
}
/** What the server accepts: the draft plus the referral code and `extra`, the trap field that people do not see. */
function submissionSchema(array $facts): V {
  return V::obj(draftShape() + ['ref' => V::str()->trim()->max(60)->def(''), 'extra' => V::str()->max(2000)->def('')])
    ->map(function (array $d) use ($facts) {
      $bad = check(0, $d, $facts) + check(1, $d, $facts) + check(2, $d, $facts) + check(3, $d, $facts);
      return $bad ? throw new Invalid($bad) : $d;
    });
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
/** Same place written slightly differently gives the same key. @param array $p {city, district?, address?} */
function addressKey(array $p): string {
  $squash = fn(string $s) => preg_replace(['/(^|\s)(ул|улица|бул|булевард|ж\s*\.?\s*к|жк|кв|бл|блок|вх|вход|ап|апартамент|ет|етаж|номер|no)(?=[\s.0-9№]|$)/u', '/[^\p{L}\p{N}]+/u'], [' ', ''], mb_strtolower($s));
  // The street decides; the district only when no street was given.
  return normalizePlace($p['city']) . '|' . (($p['address'] ?? '') !== '' ? $squash($p['address']) : '~' . $squash($p['district'] ?? ''));
}
