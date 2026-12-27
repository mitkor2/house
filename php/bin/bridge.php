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
try {
  if ($in['fn'] === 'reset') { test_reset(); $out = ['value' => null]; }
  else {
    [$module, $name] = [substr($in['fn'], 0, strrpos($in['fn'], '.')), substr($in['fn'], strrpos($in['fn'], '.') + 1)];
    if ($module === 'action') $value = table('actions')[$name = substr($in['fn'], 7)](...$in['args']);
    else {
      $q = '\\HC\\' . strtr(preg_replace('#/index$#', '', $module), ['/' => '\\', '-' => '_']) . '\\' . $name;
      if (!function_exists($q)) { if (!defined(ltrim($q, '\\'))) throw new \LogicException("not ported: $q"); $value = constant(ltrim($q, '\\')); }
      else $value = $q(...$in['args']);
    }
    $out = ['value' => $value];
  }
} catch (AppError $e) { $out = ['error' => ['kind' => 'app', 'status' => $e->status, 'message' => $e->getMessage(), 'code' => $e->errorCode]];
} catch (Invalid $e) { $out = ['error' => ['kind' => 'invalid', 'fields' => obj($e->fields)]];
} catch (Redirect $e) { $out = ['error' => ['kind' => 'redirect', 'to' => $e->to]];
} catch (\Throwable $e) { $out = ['error' => ['kind' => 'other', 'message' => $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine()]]; }
echo json_tagged($out + ['effects' => Effects::$list, 'cookies' => obj(array_map(fn($c) => $c[0], Out::$cookies))]);

function test_reset(): void {
  db()->exec('SET FOREIGN_KEY_CHECKS = 0');
  foreach (db()->raw('SHOW FULL TABLES WHERE Table_type = \'BASE TABLE\'') as $t) if (($n = array_values($t)[0]) !== '_migrations') db()->pdo->exec("TRUNCATE `$n`");
}
