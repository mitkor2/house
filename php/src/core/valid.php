<?php
namespace HC;

/**
 * The few zod features this project uses. A schema is a closure (value, path) => value that throws Invalid.
 * V::parse($schema, $value) collects every wrong field by dotted path, like ZodError in toResult().
 */
final class V {
  const DEFAULT = 'Невалидна стойност.';
  /** @param \Closure(mixed,string):mixed $f */
  private function __construct(private \Closure $f, public bool $optional = false, public mixed $default = null, public bool $hasDefault = false) {}
  public static function parse(self $s, mixed $v): mixed { return $s->run($v, ''); }
  /** [ok, value|Invalid] */
  public static function safe(self $s, mixed $v): array { try { return [true, $s->run($v, '')]; } catch (Invalid $e) { return [false, $e]; } }
  public function run(mixed $v, string $path): mixed { return ($this->f)($v, $path); }
  private static function fail(string $path, string $m = self::DEFAULT): never { throw new Invalid([$path => $m]); }
  private static function base(callable $ok, string $m = self::DEFAULT): self { return new self(fn($v, $p) => $ok($v) ? $v : self::fail($p, $m)); }

  public static function str(string $m = self::DEFAULT): self { return self::base(is_string(...), $m); }
  public static function int(string $m = self::DEFAULT): self { return new self(fn($v, $p) => is_int($v) || (is_float($v) && floor($v) === $v && abs($v) < 9e15) ? (int) $v : self::fail($p, $m)); }
  public static function num(string $m = self::DEFAULT): self { return self::base(fn($v) => is_int($v) || (is_float($v) && is_finite($v)), $m); }
  public static function bool(string $m = self::DEFAULT): self { return self::base(is_bool(...), $m); }
  public static function any(): self { return new self(fn($v) => $v); }
  public static function uuid(string $m = self::DEFAULT): self { return self::re('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$|^0{8}-0{4}-0{4}-0{4}-0{12}$|^f{8}-f{4}-f{4}-f{4}-f{12}$/iD', $m)->map(strtolower(...)); }
  public static function email(string $m = self::DEFAULT): self { return self::re("/^(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-\\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$/D", $m); }
  /** z.iso.date() */
  public static function date(string $m = self::DEFAULT): self { return self::str($m)->refine(fn($v) => preg_match('/^(\d{4})-(\d\d)-(\d\d)$/D', $v, $x) && checkdate((int) $x[2], (int) $x[3], (int) $x[1]), $m); }
  /** z.iso.datetime() or a tagged date */
  public static function datetime(string $m = self::DEFAULT): self { return new self(fn($v, $p) => $v instanceof \DateTimeImmutable ? $v : (is_string($v) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/D', $v) && strtotime($v) !== false ? date_utc($v) : self::fail($p, $m))); }
  public static function re(string $pattern, string $m = self::DEFAULT): self { return self::base(fn($v) => is_string($v) && preg_match($pattern, $v) === 1, $m); }
  public static function enum(array $values, string $m = self::DEFAULT): self { return self::base(fn($v) => in_array($v, $values, true), $m); }
  public static function literal(mixed $x, string $m = self::DEFAULT): self { return self::base(fn($v) => $v === $x, $m); }
  public static function arr(self $item, ?int $max = null, int $min = 0, string $m = self::DEFAULT): self {
    return new self(function ($v, $p) use ($item, $max, $min, $m) {
      if (!is_array($v) || !array_is_list($v) || count($v) < $min || ($max !== null && count($v) > $max)) self::fail($p, $m);
      return self::each($v, $p, fn($x, $q) => $item->run($x, $q));
    });
  }
  /** Unknown keys are dropped, refused with $strict, or kept with $loose (z.looseObject). */
  public static function obj(array $shape, bool $strict = false, bool $loose = false): self {
    return new self(function ($v, $p) use ($shape, $strict, $loose) {
      if ($v instanceof \stdClass) $v = (array) $v;
      if (!is_array($v) || ($v !== [] && array_is_list($v))) self::fail($p);
      if ($strict && ($x = array_diff_key($v, $shape))) self::fail(self::join($p, (string) array_key_first($x)));
      $out = []; $bad = [];
      foreach ($shape as $k => $s) {
        if (!array_key_exists($k, $v)) { if ($s->hasDefault) { $out[$k] = $s->default; continue; } if ($s->optional) continue; }
        try { $out[$k] = $s->run($v[$k] ?? null, self::join($p, $k)); } catch (Invalid $e) { $bad += $e->fields; }
      }
      return $bad ? throw new Invalid($bad) : ($loose ? $out + $v : $out);
    });
  }
  /** z.record(). An empty map comes back as stdClass. */
  public static function rec(self $key, self $value): self {
    return new self(function ($v, $p) use ($key, $value) {
      if ($v instanceof \stdClass) return $v;
      if (!is_array($v) || ($v !== [] && array_is_list($v))) self::fail($p);
      foreach (array_keys($v) as $k) $key->run((string) $k, $p);
      return obj(self::each($v, $p, fn($x, $q) => $value->run($x, $q)));
    });
  }
  /** The first schema that accepts the value. */
  public static function union(self ...$s): self { return new self(function ($v, $p) use ($s) { foreach ($s as $x) try { return $x->run($v, $p); } catch (Invalid $e) {} throw $e; }); }
  /** z.discriminatedUnion() */
  public static function tagged(string $key, array $by): self { return new self(function ($v, $p) use ($key, $by) { $t = is_array($v) ? $v[$key] ?? null : null; return is_string($t) && isset($by[$t]) ? $by[$t]->run($v, $p) : self::fail(self::join($p, $key)); }); }

  public function nullable(): self { return new self(fn($v, $p) => $v === null ? null : $this->run($v, $p), $this->optional, $this->default, $this->hasDefault); }
  /** The key may be missing; it then stays missing. */
  public function opt(): self { return new self($this->f, true); }
  public function def(mixed $d): self { return new self($this->f, true, $d, true); }
  public function map(callable $f): self { return new self(fn($v, $p) => $f($this->run($v, $p)), $this->optional, $this->default, $this->hasDefault); }
  public function refine(callable $ok, string $m = self::DEFAULT, string $at = ''): self { return new self(function ($v, $p) use ($ok, $m, $at) { $x = $this->run($v, $p); return $ok($x) ? $x : self::fail($at === '' ? $p : self::join($p, $at), $m); }, $this->optional, $this->default, $this->hasDefault); }
  /** JS trim(): also removes no-break spaces. */
  public function trim(): self { return $this->map(js_trim(...)); }
  public function lower(): self { return $this->map(mb_strtolower(...)); }
  /** Length of a text (UTF-16 units, like JS), size of a list, or value of a number. */
  public function min(int|float $n, string $m = self::DEFAULT): self { return $this->refine(fn($v) => self::size($v) >= $n, $m); }
  public function max(int|float $n, string $m = self::DEFAULT): self { return $this->refine(fn($v) => self::size($v) <= $n, $m); }
  public function match(string $pattern, string $m = self::DEFAULT): self { return $this->refine(fn($v) => preg_match($pattern, $v) === 1, $m); }

  private static function size(mixed $v): int|float { return is_string($v) ? js_len($v) : (is_array($v) ? count($v) : $v); }
  private static function join(string $p, string $k): string { return $p === '' ? $k : "$p.$k"; }
  private static function each(array $v, string $p, callable $f): array {
    $out = []; $bad = [];
    foreach ($v as $k => $x) try { $out[$k] = $f($x, self::join($p, (string) $k)); } catch (Invalid $e) { $bad += $e->fields; }
    return $bad ? throw new Invalid($bad) : $out;
  }
}
function js_trim(string $s): string { return preg_replace('/^[\s\x{FEFF}\p{Z}]+|[\s\x{FEFF}\p{Z}]+$/u', '', $s) ?? $s; }
function js_len(string $s): int { return intdiv(strlen(mb_convert_encoding($s, 'UTF-16LE', 'UTF-8')), 2); }
