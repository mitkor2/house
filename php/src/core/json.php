<?php
namespace HC;

/** Objects become arrays; an empty object stays `new stdClass`, so `{}` and `[]` survive a round trip. */
function json_dec(string $s): mixed { return from_std(json_decode($s, false, 512, JSON_THROW_ON_ERROR)); }
function from_std(mixed $v): mixed {
  if ($v instanceof \stdClass) { $a = (array) $v; return $a === [] ? $v : array_map(from_std(...), $a); }
  return is_array($v) ? array_map(from_std(...), $v) : $v;
}
/** Plain JSON, dates as ISO strings: API answers and JSON columns. */
function json_enc(mixed $v): string { return json_encode(walk_dates($v, fn($d) => iso($d)), JSON_FLAGS); }
/** For our own browser runtime and the test bridge: dates stay dates. */
function json_tagged(mixed $v): string { return json_encode(walk_dates($v, fn($d) => ['$d' => iso($d)]), JSON_FLAGS); }
const JSON_FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
function walk_dates(mixed $v, callable $f): mixed {
  if ($v instanceof \DateTimeInterface) return $f($v);
  if ($v instanceof \stdClass) return (object) array_map(fn($x) => walk_dates($x, $f), (array) $v);
  return is_array($v) ? array_map(fn($x) => walk_dates($x, $f), $v) : $v;
}
/** Reads what the runtime sends: `$d` dates, `$f` form fields. */
function json_untag(mixed $v): mixed {
  if (!is_array($v)) return $v;
  if (count($v) === 1 && isset($v['$d'])) return sent_date($v['$d']);
  if (count($v) === 1 && array_key_exists('$f', $v)) return new FormData((array) $v['$f']);
  return array_map(json_untag(...), $v);
}
/** Only what Date.toISOString() writes. PHP's own parser takes far more and quotes the text in its error. */
function sent_date(mixed $s): \DateTimeImmutable {
  $d = is_string($s) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/D', $s) ? date_create_immutable($s, utc()) : false;
  return $d ?: throw new AppError(400, 'Проверете въведените данни.', 'invalid');
}
/** For a map that may be empty: `{}` instead of `[]`. */
function obj(array $a): array|\stdClass { return $a === [] ? new \stdClass : $a; }
/** The other way: read a map that may be an empty stdClass. */
function arr(mixed $v): array { return is_array($v) ? $v : ($v instanceof \stdClass ? (array) $v : []); }
function is_list(mixed $v): bool { return is_array($v) && array_is_list($v); }

final class FormData {
  /** @param array<array{0:string,1:string}> $pairs */
  public function __construct(private array $pairs) {}
  public function get(string $k): ?string { foreach ($this->pairs as $p) if ($p[0] === $k) return (string) $p[1]; return null; }
  public function getAll(string $k): array { return array_values(array_map(fn($p) => (string) $p[1], array_filter($this->pairs, fn($p) => $p[0] === $k))); }
  /** Object.fromEntries(form) */
  public function all(): array { $o = []; foreach ($this->pairs as $p) $o[$p[0]] = (string) $p[1]; return $o; }
}

/** Dates are UTC DateTimeImmutable with milliseconds, like a JS Date. */
function utc(): \DateTimeZone { static $z; return $z ??= new \DateTimeZone('UTC'); }
function now(): \DateTimeImmutable { return date_ms((int) floor(microtime(true) * 1000)); }
function date_utc(string $s): \DateTimeImmutable { return (new \DateTimeImmutable($s, utc()))->setTimezone(utc()); }
function date_ms(int $ms): \DateTimeImmutable { return (new \DateTimeImmutable('@' . intdiv($ms - (($ms % 1000) + 1000) % 1000, 1000)))->setTimezone(utc())->modify('+' . ((($ms % 1000) + 1000) % 1000) . ' msec'); }
/** d.getTime() */
function ms(\DateTimeInterface $d): int { return $d->getTimestamp() * 1000 + (int) $d->format('v'); }
function iso(\DateTimeInterface $d): string { return \DateTimeImmutable::createFromInterface($d)->setTimezone(utc())->format('Y-m-d\TH:i:s.v\Z'); }
