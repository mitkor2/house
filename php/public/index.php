<?php
declare(strict_types=1);
// Under `php -S` ready files are served as they are; on the hosting Apache does it (.htaccess).
if (PHP_SAPI === 'cli-server' && ($p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)) !== '/' && !str_contains($p, '..') && is_file(__DIR__ . $p) && !str_ends_with($p, '.php')) return false;
// On the hosting the application lives outside the web folder and app.php says where.
$app = is_file(__DIR__ . '/app.php') ? require __DIR__ . '/app.php' : dirname(__DIR__);
require "$app/src/bootstrap.php";
\HC\send(\HC\dispatch());
// The browser has its answer; mail and PDF work continues without it. Cron repeats whatever does not finish here.
if (\HC\req()->method === 'POST' && !\HC\cfg()['test']) {
  ignore_user_abort(true);
  if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); try { \HC\run_jobs(120); } catch (Throwable $e) { \HC\log_error('jobs after request', $e); } }
}
