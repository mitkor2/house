<?php
namespace HC;

/**
 * Secrets live in a PHP file outside the web folder (HC_CONFIG, or ../config.php next to the application), never in the repository.
 * Environment variables HC_<KEY> win; tests use them.
 */
function cfg(): array {
  static $c;
  return $c ??= (function () {
    $file = getenv('HC_CONFIG') ?: dirname(__DIR__, 3) . '/config.php';
    $given = is_file($file) ? require $file : [];
    $c = $given + [
      'app_url' => 'http://localhost:3300', 'site_url' => '', 'app_secret' => '',
      'db_dsn' => 'mysql:host=127.0.0.1;dbname=housecheck;charset=utf8mb4', 'db_user' => '', 'db_password' => '',
      'storage_driver' => 'local', 'storage_dir' => dirname(__DIR__, 3) . '/storage', 's3_endpoint' => '', 's3_region' => 'auto', 's3_bucket' => '', 's3_access_key' => '', 's3_secret_key' => '',
      'mail_driver' => 'smtp', 'mail_dir' => '', 'smtp_host' => 'localhost', 'smtp_port' => 587, 'smtp_user' => '', 'smtp_password' => '', 'mail_from' => 'House Check <noreply@housecheck.invalid>',
      'sms_driver' => 'fake', 'trust_proxy' => false, 'tmp_dir' => dirname(__DIR__, 3) . '/tmp', 'log_file' => dirname(__DIR__, 3) . '/log/app.log', 'test' => false,
    ];
    foreach ($c as $k => $v) if (($e = getenv('HC_' . strtoupper($k))) !== false) $c[$k] = is_bool($v) ? $e === 'true' : (is_int($v) ? (int) $e : $e);
    if (strlen($c['app_secret']) < 32) throw new \RuntimeException('app_secret is missing or shorter than 32 characters');
    return $c;
  })();
}
function origin_of(string $url): string { $u = parse_url($url); return "{$u['scheme']}://{$u['host']}" . (isset($u['port']) ? ":{$u['port']}" : ''); }
/** Where clients go: the site, request tracking, reports. */
function site_link(string $path): string { return origin_of(cfg()['site_url'] ?: cfg()['app_url']) . $path; }
/** Where the team works. */
function staff_link(string $path): string { return origin_of(cfg()['app_url']) . $path; }
function own_origins(): array { return array_map(origin_of(...), array_filter([cfg()['app_url'], cfg()['site_url']])); }
