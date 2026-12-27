<?php
/** Writes, opens by link and deletes one file, so a wrong key stops the installation and not the first inspection. `php php/bin/storage-check.php` */
declare(strict_types=1);
namespace HC;
use function HC\server\storage\storage;
require __DIR__ . '/../src/bootstrap.php';
if (PHP_SAPI !== 'cli') exit;

$folder = 'check/' . uuid() . '/';
$text = 'house check';
try {
  storage()->put("{$folder}test.txt", $text, 'text/plain');
  if (storage()->get("{$folder}test.txt") !== $text) throw new \RuntimeException('read back something else');
  $url = storage()->signedUrl("{$folder}test.txt", downloadName: 'проба 1.txt');
  if (str_starts_with($url, 'http')) {
    $c = curl_init($url);
    curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
    if (curl_exec($c) !== $text) throw new \RuntimeException('link answered ' . curl_getinfo($c, CURLINFO_RESPONSE_CODE));
  }
  storage()->deletePrefix($folder);
  try { storage()->get("{$folder}test.txt"); $left = true; } catch (\RuntimeException) { $left = false; }
  if ($left) throw new \RuntimeException('the file was not deleted');
  echo "Хранилището за файлове работи.\n";
} catch (\Throwable $e) {
  fwrite(STDERR, "Хранилището за файлове не работи: {$e->getMessage()}\n");
  exit(1);
}
