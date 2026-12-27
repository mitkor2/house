<?php
namespace HC\server\rate_limit;
use HC\AppError;
use function HC\{db, hmac, now, req};

/** Atomic fixed window. Returns false when the limit is exceeded. */
function hit(string $scope, string $subject, int $limit, int $windowSec): bool {
  $key = "$scope:" . hmac('rate-limit', $subject);
  $end = now()->modify("+$windowSec seconds");
  db()->exec('INSERT INTO rate_limits (`key`, count, window_ends_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE
    count = IF(window_ends_at < ?, 1, count + 1), window_ends_at = IF(window_ends_at < ?, VALUES(window_ends_at), window_ends_at)', [$key, $end, now(), now()]);
  return (int) (db()->raw('SELECT count FROM rate_limits WHERE `key` = ?', [$key])[0]['count'] ?? 0) <= $limit;
}
function enforce(string $scope, string $subject, int $limit, int $windowSec): void {
  if (!hit($scope, $subject, $limit, $windowSec)) throw new AppError(429, 'Твърде много опити. Опитайте по-късно.', 'rate_limited');
}
/** One IPv6 customer owns a whole /64, so the last half says nothing about who it is. */
function ipSubject(string $ip): string {
  if (!str_contains($ip, ':') || str_contains($ip, '.')) return preg_replace('/^::ffff:/i', '', $ip);
  $b = @inet_pton($ip);
  return $b === false ? $ip : implode(':', array_map(fn($h) => ltrim($h, '0') ?: '0', str_split(bin2hex(substr($b, 0, 8)), 4))) . '::/64';
}
function visitorIp(): string { return ipSubject(req()->ip()); }
function enforceIp(string $scope, int $limit, int $windowSec): void { enforce($scope, visitorIp(), $limit, $windowSec); }
/** Counted per visitor and account, so a stranger who knows an e-mail cannot lock its owner out; the wide limit per account stops guessing from many addresses. */
function enforceLogin(string $account): void {
  $ip = visitorIp();
  enforce('login-ip', $ip, 30, 900);
  enforce('login', "$account|$ip", 8, 900);
  enforce('login-account', $account, 100, 900);
}
