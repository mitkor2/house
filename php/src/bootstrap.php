<?php
declare(strict_types=1);
namespace HC;

error_reporting(E_ALL);
ini_set('display_errors', '0');
date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');
set_error_handler(function (int $no, string $msg, string $file, int $line): bool {
  if (!(error_reporting() & $no)) return false;
  throw new \ErrorException($msg, 0, $no, $file, $line);
});
if (is_file(__DIR__ . '/../vendor/autoload.php')) require __DIR__ . '/../vendor/autoload.php';
foreach (['config', 'json', 'db', 'http', 'crypto', 'valid', 'queue', 'router'] as $f) require __DIR__ . "/core/$f.php";
/** src/domain and src/server hold namespaced functions, one file per TypeScript module: server/messaging/pdf-job.ts is HC\server\messaging\pdf_job. */
foreach (['domain', 'server'] as $dir)
  foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(__DIR__ . "/$dir", \FilesystemIterator::SKIP_DOTS)) as $f)
    if ($f->getExtension() === 'php') require $f->getPathname();
require __DIR__ . '/site/layout.php';
