<?php
namespace HC\server\storage;
use function HC\{cfg, hmac, hmac_valid, origin_of};

const TTL = 300;
function disposition(string $name): string { return "attachment; filename*=UTF-8''" . rawurlencode($name); }
/** `reports/<id>/`, never a whole area of the store. */
function assertFolder(string $prefix): void { if (!preg_match('~^[a-z]+/[A-Za-z0-9_-]+/$~D', $prefix)) throw new \RuntimeException('bad storage prefix'); }

/** Private object store. Callers must authorise before handing out signedUrl(). */
interface Storage {
  public function put(string $key, string $data, string $contentType): void;
  public function get(string $key): string;
  public function delete(string $key): void;
  /** Everything under a folder; $prefix ends with a slash. */
  public function deletePrefix(string $prefix): void;
  /** Short-lived link; $downloadName forces a download. */
  public function signedUrl(string $key, int $ttlSec = TTL, ?string $downloadName = null): string;
}

/** Files outside the web folder, served by /api/files with an HMAC-signed, expiring query. */
final class LocalStorage implements Storage {
  /** Where the file is; refuses anything outside the store. */
  public function file(string $key): string {
    if ($key === '' || $key[0] === '/' || preg_match('~(^|/)\.{1,2}(/|$)|[\\\\\0]~', $key)) throw new \RuntimeException('bad storage key');
    return rtrim(cfg()['storage_dir'], '/') . "/$key";
  }
  public function put(string $key, string $data, string $contentType): void {
    $file = $this->file($key);
    if (!is_dir(dirname($file))) @mkdir(dirname($file), 0700, true);
    // Never half a file under its real name.
    $tmp = "$file." . bin2hex(random_bytes(4)) . '.part';
    if (file_put_contents($tmp, $data) !== strlen($data) || !rename($tmp, $file)) { @unlink($tmp); throw new \RuntimeException('cannot write to the store'); }
  }
  public function get(string $key): string {
    $file = $this->file($key);
    return is_file($file) ? file_get_contents($file) : throw new \RuntimeException('no such file in the store');
  }
  public function delete(string $key): void { if (is_file($f = $this->file($key))) unlink($f); }
  public function deletePrefix(string $prefix): void {
    assertFolder($prefix);
    $dir = $this->file(rtrim($prefix, '/'));
    if (!is_dir($dir)) return;
    foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS), \RecursiveIteratorIterator::CHILD_FIRST) as $f) $f->isDir() && !$f->isLink() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    rmdir($dir);
  }
  public function signedUrl(string $key, int $ttlSec = TTL, ?string $downloadName = null): string {
    $q = http_build_query(['key' => $key, 'exp' => (string) (time() + $ttlSec), 'name' => $downloadName ?? '']);
    return "/api/files?$q&sig=" . rawurlencode(hmac('file', $q));
  }
}
/** @param array $query of the request @return ?array{key:string,disposition:?string} */
function verifyLocalUrl(array $query): ?array {
  $sig = $query['sig'] ?? null;
  unset($query['sig']);
  if (!is_string($sig) || array_filter($query, is_string(...)) !== $query || !hmac_valid('file', http_build_query($query), $sig) || (int) ($query['exp'] ?? 0) < time()) return null;
  return ['key' => $query['key'], 'disposition' => $query['name'] !== '' ? disposition($query['name']) : null];
}

/** Cloudflare R2 or another S3-compatible store: AWS Signature 4 over curl, addresses with the bucket in the path. */
final class S3Storage implements Storage {
  private function path(string $key): string { return '/' . implode('/', array_map(rawurlencode(...), explode('/', cfg()['s3_bucket'] . "/$key"))); }
  private function query(array $q): string { ksort($q, SORT_STRING); return implode('&', array_map(fn($k, $v) => rawurlencode((string) $k) . '=' . rawurlencode((string) $v), array_keys($q), $q)); }
  private function host(): string { return preg_replace('~^https?://~', '', origin_of(cfg()['s3_endpoint'])); }
  private function signature(string $method, string $path, string $query, array $headers, string $hash, string $time): string {
    $canonical = "$method\n$path\n$query\n" . implode('', array_map(fn($k, $v) => "$k:$v\n", array_keys($headers), $headers)) . "\n" . implode(';', array_keys($headers)) . "\n$hash";
    $key = 'AWS4' . cfg()['s3_secret_key'];
    foreach ([substr($time, 0, 8), cfg()['s3_region'], 's3', 'aws4_request'] as $part) $key = hash_hmac('sha256', $part, $key, true);
    return hash_hmac('sha256', "AWS4-HMAC-SHA256\n$time\n{$this->scope($time)}\n" . hash('sha256', $canonical), $key);
  }
  private function scope(string $time): string { return substr($time, 0, 8) . '/' . cfg()['s3_region'] . '/s3/aws4_request'; }

  private function send(string $method, string $path, array $query = [], string $body = '', ?string $type = null): string {
    $q = $this->query($query);
    for ($try = 1; ; $try++) {
      $time = gmdate('Ymd\THis\Z');
      $hash = hash('sha256', $body);
      $h = ($type ? ['content-type' => $type] : []) + ['host' => $this->host(), 'x-amz-content-sha256' => $hash, 'x-amz-date' => $time];
      $auth = 'AWS4-HMAC-SHA256 Credential=' . cfg()['s3_access_key'] . "/{$this->scope($time)}, SignedHeaders=" . implode(';', array_keys($h)) . ', Signature=' . $this->signature($method, $path, $q, $h, $hash, $time);
      $c = curl_init(origin_of(cfg()['s3_endpoint']) . $path . ($q === '' ? '' : "?$q"));
      curl_setopt_array($c, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => ["Authorization: $auth", 'Expect:', ...array_map(fn($k, $v) => "$k: $v", array_keys($h), $h)],
      ] + ($method === 'PUT' ? [CURLOPT_POSTFIELDS => $body] : []));
      $answer = curl_exec($c);
      $status = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
      if ($answer !== false && $status >= 200 && $status < 300) return $answer;
      // Every request here may be repeated safely.
      if ($try < 3 && ($answer === false || $status >= 500 || $status === 429)) { usleep(200_000 * $try); continue; }
      $code = is_string($answer) && preg_match('~<Code>(\w+)</Code>~', $answer, $m) ? $m[1] : curl_error($c);
      throw new \RuntimeException("store answered $status $code");
    }
  }
  public function put(string $key, string $data, string $contentType): void { $this->send('PUT', $this->path($key), [], $data, $contentType); }
  public function get(string $key): string { return $this->send('GET', $this->path($key)); }
  public function delete(string $key): void { $this->send('DELETE', $this->path($key)); }
  public function deletePrefix(string $prefix): void {
    assertFolder($prefix);
    for (;;) {
      $xml = simplexml_load_string($this->send('GET', '/' . rawurlencode(cfg()['s3_bucket']), ['list-type' => '2', 'prefix' => $prefix, 'max-keys' => '50']));
      $keys = [];
      foreach ($xml->Contents as $o) $keys[] = (string) $o->Key;
      if (!$keys) return;
      foreach ($keys as $k) $this->delete($k);
    }
  }
  public function signedUrl(string $key, int $ttlSec = TTL, ?string $downloadName = null): string {
    $time = gmdate('Ymd\THis\Z');
    $path = $this->path($key);
    $q = $this->query([
      'X-Amz-Algorithm' => 'AWS4-HMAC-SHA256', 'X-Amz-Credential' => cfg()['s3_access_key'] . '/' . $this->scope($time), 'X-Amz-Date' => $time, 'X-Amz-Expires' => (string) $ttlSec, 'X-Amz-SignedHeaders' => 'host',
    ] + ($downloadName ? ['response-content-disposition' => disposition($downloadName)] : []));
    return origin_of(cfg()['s3_endpoint']) . "$path?$q&X-Amz-Signature=" . $this->signature('GET', $path, $q, ['host' => $this->host()], 'UNSIGNED-PAYLOAD', $time);
  }
}
function storage(): Storage { static $s; return $s ??= cfg()['storage_driver'] === 's3' ? new S3Storage : new LocalStorage; }
