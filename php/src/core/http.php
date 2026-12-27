<?php
namespace HC;

/** An error whose message is safe and useful to show (in Bulgarian). */
class AppError extends \RuntimeException {
  public function __construct(public int $status, string $message, public string $errorCode = 'error') { parent::__construct($message); }
}
/** What zod threw: messages by dotted path. */
final class Invalid extends \RuntimeException {
  /** @param array<string,string> $fields */
  public function __construct(public array $fields) { parent::__construct('invalid input'); }
}
final class Redirect extends \RuntimeException { public function __construct(public string $to) { parent::__construct('redirect'); } }
/** Next's notFound() in a page. */
final class PageNotFound extends \RuntimeException {}
function not_found(): AppError { return new AppError(404, 'Не е намерено.', 'not_found'); }
function forbidden(string $m = 'Нямате права за това действие.'): AppError { return new AppError(403, $m, 'forbidden'); }

/** {ok:false,error,code,fields?,status}: the same shape as toResult() in src/server/errors.ts. */
function to_result(\Throwable $e): array {
  if ($e instanceof AppError) return ['ok' => false, 'error' => $e->getMessage(), 'code' => $e->errorCode, 'status' => $e->status];
  if ($e instanceof Invalid) return ['ok' => false, 'error' => 'Проверете въведените данни.', 'code' => 'invalid', 'fields' => obj($e->fields), 'status' => 422];
  log_error('unexpected error', $e);
  return ['ok' => false, 'error' => 'Нещо се обърка. Опитайте отново.', 'code' => 'unexpected', 'status' => 500];
}
/** action(async () => …): wrap every server action that returned an ActionResult. */
function action(callable $fn): array {
  try {
    $data = $fn();
    return $data === null ? ['ok' => true] : ['ok' => true, 'data' => $data];
  } catch (Redirect $e) { throw $e; } catch (\Throwable $e) { $r = to_result($e); unset($r['status']); return $r; }
}

/** Bytes that are not UTF-8 become `?`, in names and values. */
function scrub(array $a): array {
  $o = [];
  foreach ($a as $k => $v) $o[is_string($k) ? mb_scrub($k) : $k] = is_array($v) ? scrub($v) : mb_scrub((string) $v);
  return $o;
}
/** One incoming request. Tests replace it. */
final class Req {
  public function __construct(public string $method, public string $path, public array $query, public array $headers, public array $cookies, private ?string $body = null) {}
  public static function fromGlobals(): self {
    $h = [];
    foreach ($_SERVER as $k => $v) if (str_starts_with($k, 'HTTP_')) $h[strtolower(strtr(substr($k, 5), '_', '-'))] = $v;
    foreach (['CONTENT_TYPE' => 'content-type', 'CONTENT_LENGTH' => 'content-length'] as $k => $n) if (isset($_SERVER[$k])) $h[$n] = $_SERVER[$k];
    return new self($_SERVER['REQUEST_METHOD'] ?? 'GET', mb_scrub(rawurldecode(explode('?', $_SERVER['REQUEST_URI'] ?? '/')[0] ?: '/')), scrub($_GET), $h, $_COOKIE);
  }
  public function header(string $n): ?string { return $this->headers[strtolower($n)] ?? null; }
  /** Refuses bodies over the limit before and while reading. */
  public function body(int $limit = 2_000_000): string {
    if ($this->body !== null) $b = $this->body;
    else {
      if ((int) $this->header('content-length') > $limit) throw new AppError(413, 'Файлът е твърде голям.', 'too_large');
      $b = (string) file_get_contents('php://input', length: $limit + 1);
    }
    if (strlen($b) > $limit) throw new AppError(413, 'Файлът е твърде голям.', 'too_large');
    return $b;
  }
  public function json(int $limit = 2_000_000): mixed {
    try { return json_dec($this->body($limit)); } catch (\JsonException) { throw new AppError(400, 'Проверете въведените данни.', 'invalid'); }
  }
  /** The browser's own address. Behind a proxy set trust_proxy; then only the last X-Forwarded-For entry counts. */
  public function ip(): string {
    $last = trim(substr((string) strrchr(',' . $this->header('x-forwarded-for'), ','), 1));
    return cfg()['trust_proxy'] && $last !== '' ? $last : ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
  }
}
function req(?Req $set = null): Req { static $r; if ($set) $r = $set; return $r ??= Req::fromGlobals(); }

final class Response {
  /** @param string|callable():void $body */
  public function __construct(public mixed $body = '', public int $status = 200, public array $headers = []) {}
  public static function json(mixed $v, int $status = 200, array $headers = []): self { return new self(json_enc($v), $status, ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store'] + $headers); }
  public static function redirect(string $to, int $status = 307): self { return new self('', $status, ['Location' => $to, 'Cache-Control' => 'no-store']); }
}
/** handle(async () => Response): wrap every raw route. */
function handle(callable $fn): Response {
  try { return $fn(); } catch (Redirect $e) { return Response::redirect($e->to); } catch (\Throwable $e) { $r = to_result($e); $s = $r['status']; unset($r['status']); return Response::json($r, $s); }
}
/** Cookies set while handling this request; index.php sends them, tests read them. */
final class Out { public static array $cookies = []; public static bool $refresh = false; }
function set_cookie(string $name, string $value, ?\DateTimeInterface $expires, bool $secure): void { Out::$cookies[$name] = [$value, $expires, $secure]; }
/** revalidatePath(): the runtime reloads the data of the open page after this action. */
function refresh(): void { Out::$refresh = true; }
/** Every state-changing request must come from our own pages. */
function assert_same_origin(): void { if (!in_array(req()->header('origin'), own_origins(), true)) throw forbidden('Заявката е отхвърлена.'); }

/** Ids only: never names, phones, addresses or tokens. */
function log_line(string $level, string $msg, array $ids = []): void {
  if (!($f = cfg()['log_file'])) return;
  if (!is_dir(dirname($f))) @mkdir(dirname($f), 0700, true);
  @file_put_contents($f, json_encode(['t' => iso(now()), 'level' => $level, 'msg' => $msg] + $ids, JSON_FLAGS) . "\n", FILE_APPEND | LOCK_EX);
}
function log_error(string $msg, \Throwable $e, array $ids = []): void {
  // A database message can quote the values of the row, so only its code is kept.
  $text = $e instanceof \PDOException ? 'SQL ' . ($e->errorInfo[1] ?? $e->getCode()) : ($e instanceof \DateMalformedStringException ? 'date' : preg_replace(['/[^\s@]+@[^\s@]+/', '/\+?\d[\d\s]{6,}/'], '[…]', $e->getMessage()));
  log_line('error', $msg, $ids + ['error' => $e::class, 'text' => mb_substr($text, 0, 300), 'at' => basename($e->getFile()) . ':' . $e->getLine()]);
}
