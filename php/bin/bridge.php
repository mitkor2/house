<?php
/**
 * Test only (vitest.php.config.ts): lets the TypeScript tests call the PHP functions of the same name.
 * Lives outside php/public and refuses to run without HC_TEST.
 */
declare(strict_types=1);
namespace HC;
require __DIR__ . '/../src/bootstrap.php';
if (!cfg()['test']) { http_response_code(404); exit; }
header('Content-Type: application/json');
$in = json_untag(json_dec(file_get_contents('php://input')));
req(new Req($in['method'] ?? 'POST', $in['path'] ?? '/', [], arr($in['headers'] ?? []), arr($in['cookies'] ?? [])));
$_SERVER['REMOTE_ADDR'] = $in['ip'] ?? '127.0.0.1';
$_SERVER['DOCUMENT_ROOT'] = getenv('HC_PUBLIC') ?: $_SERVER['DOCUMENT_ROOT']; // built files
try {
  if ($in['fn'] === 'reset') { test_reset(); $out = ['value' => null]; }
  elseif (str_starts_with($in['fn'], 'storage:')) {
    [$m, $a] = [substr($in['fn'], 8), $in['args']];
    if ($m === 'put') $a[1] = base64_decode($a[1]);
    $r = server\storage\storage()->$m(...$a);
    $out = ['value' => $m === 'get' ? base64_encode($r) : $r];
  }
  elseif ($in['fn'] === 'pdf') $out = ['value' => base64_encode(server\report\pdf\renderPdf($in['args'][0]))];
  elseif ($in['fn'] === 'http') {
    [$method, $path, $query, $headers, $body] = $in['args'];
    read_multipart(arr($headers)['content-type'] ?? '', base64_decode($body));
    req(new Req($method, $path, arr($query), arr($headers), arr($in['cookies'] ?? []), base64_decode($body)));
    $r = dispatch();
    if (is_callable($r->body) && !is_string($r->body)) { ob_start(); ($r->body)(); $r->body = ob_get_clean(); }
    $out = ['value' => ['status' => $r->status, 'headers' => obj($r->headers), 'body' => base64_encode($r->body)]];
  }
  else {
    if ($schema = str_starts_with($in['fn'], 'schema:')) [$in['fn'], $in['args'], $input] = [substr($in['fn'], 7), ...$in['args']];
    [$module, $name] = [substr($in['fn'], 0, strrpos($in['fn'], '.')), substr($in['fn'], strrpos($in['fn'], '.') + 1)];
    if (str_starts_with($in['fn'], 'action.')) $value = call_action(table('actions')[substr($in['fn'], 7)] ?? throw new \LogicException("not ported: $in[fn]"), $in['args']);
    else {
      $q = '\\HC\\' . strtr(preg_replace('#/index$#', '', $module), ['/' => '\\', '-' => '_']) . '\\' . $name;
      if (!function_exists($q)) { if (!defined(ltrim($q, '\\'))) throw new \LogicException("not ported: $q"); $value = constant(ltrim($q, '\\')); }
      // transition() and audit() take a plain array last.
      else $value = $q(...(in_array($name, ['transition', 'audit'], true) ? array_map(fn($a) => $a instanceof \stdClass ? (array) $a : $a, $in['args']) : $in['args']));
    }
    $out = ['value' => $schema ? V::parse($value, $input) : $value];
  }
} catch (AppError $e) { $out = ['error' => ['kind' => 'app', 'status' => $e->status, 'message' => $e->getMessage(), 'code' => $e->errorCode]];
} catch (Invalid $e) { $out = ['error' => ['kind' => 'invalid', 'fields' => obj($e->fields)]];
} catch (domain\checklist\edit\EditError $e) { $out = ['error' => ['kind' => 'edit', 'message' => $e->getMessage()]];
} catch (Redirect $e) { $out = ['error' => ['kind' => 'redirect', 'to' => $e->to]];
} catch (\Throwable $e) { $out = ['error' => ['kind' => 'other', 'message' => $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine()]]; }
echo json_tagged($out + ['effects' => Effects::$list, 'cookies' => obj(array_map(fn($c) => $c[0], Out::$cookies)), 'cookieOptions' => ['httpOnly' => COOKIE_OPTIONS['httponly'], 'sameSite' => strtolower(COOKIE_OPTIONS['samesite']), 'path' => COOKIE_OPTIONS['path'], 'secure' => array_values(Out::$cookies)[0][2] ?? false]]);

function test_reset(): void {
  db()->exec('SET FOREIGN_KEY_CHECKS = 0');
  foreach (db()->raw('SHOW FULL TABLES WHERE Table_type = \'BASE TABLE\'') as $t) if (($n = array_values($t)[0]) !== '_migrations') db()->pdo->exec("TRUNCATE `$n`");
}

/** Fills $_POST and $_FILES the way PHP does for a real upload. */
function read_multipart(string $type, string $body): void {
  if (!preg_match('/^multipart\/form-data; boundary=(.+)$/', $type, $m)) return;
  foreach (array_slice(explode("--$m[1]", "\r\n$body"), 1, -1) as $part) {
    [$head, $data] = explode("\r\n\r\n", substr($part, 2, -2), 2);
    preg_match('/ name="([^"]*)"(?:; filename="([^"]*)")?/', $head, $n);
    if (!isset($n[2])) { $_POST[$n[1]] = $data; continue; }
    file_put_contents($tmp = tempnam(sys_get_temp_dir(), 'hc'), $data);
    register_shutdown_function(unlink(...), $tmp);
    $_FILES[$n[1]] = ['name' => $n[2], 'tmp_name' => $tmp, 'size' => strlen($data), 'error' => UPLOAD_ERR_OK];
  }
}

/** authorization.test.ts calls every action with the same senseless arguments; one of the wrong type would stop before the check of the role. */
function call_action(\Closure $fn, array $args): mixed {
  foreach ((new \ReflectionFunction($fn))->getParameters() as $i => $p) {
    $type = $p->getType() instanceof \ReflectionNamedType ? $p->getType()->getName() : 'mixed';
    if (!array_key_exists($i, $args)) { if ($p->isOptional()) break; $args[$i] = $type === 'string' ? '' : null; }
    if ($type === FormData::class && !($args[$i] ?? null) instanceof FormData) $args[$i] = new FormData([]);
    elseif ($type === 'array' && !is_array($args[$i])) $args[$i] = arr($args[$i]);
    elseif ($type === 'string' && ($args[$i] ?? null) instanceof FormData) $args[$i] = '';
  }
  return $fn(...$args);
}
