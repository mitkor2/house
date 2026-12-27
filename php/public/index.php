<?php
declare(strict_types=1);
// Under `php -S` ready files are served as they are; on the hosting Apache does it (.htaccess).
if (PHP_SAPI === 'cli-server' && ($p = rawurldecode(explode('?', $_SERVER['REQUEST_URI'])[0])) !== '/' && !str_contains($p, '..') && is_file(__DIR__ . $p) && !str_ends_with($p, '.php')) return false;
// On the hosting the application lives outside the web folder and app.php says where.
$app = is_file(__DIR__ . '/app.php') ? require __DIR__ . '/app.php' : dirname(__DIR__);
require "$app/src/bootstrap.php";
try { \HC\send(\HC\dispatch()); } catch (Throwable $e) {
  \HC\log_error('request failed', $e);
  if (!headers_sent()) { http_response_code(500); header('Content-Type: text/plain; charset=utf-8'); }
  echo 'Нещо се обърка. Опитайте отново.';
}
// The browser has its answer; mail and PDF work continues without it. Cron repeats whatever does not finish here.
if (\HC\req()->method === 'POST' && !\HC\cfg()['test']) {
  ignore_user_abort(true);
  if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); set_time_limit(300); try { \HC\run_jobs(120); } catch (Throwable $e) { \HC\log_error('jobs after request', $e); } }
}
