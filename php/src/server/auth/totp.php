<?php
namespace HC\server\auth\totp;
use function HC\{db, decrypt, encrypt};

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(string $bytes): string {
  $bits = '';
  foreach (str_split($bytes) as $b) $bits .= sprintf('%08b', ord($b));
  return implode('', array_map(fn($x) => ABC[bindec(str_pad($x, 5, '0'))], str_split($bits, 5)));
}
function fromBase32(string $s): string {
  $bits = '';
  foreach (str_split($s) as $c) $bits .= sprintf('%05b', strpos(ABC, $c));
  return implode('', array_map(fn($x) => chr(bindec($x)), str_split(substr($bits, 0, intdiv(strlen($bits), 8) * 8), 8)));
}
function newTotpSecret(): string { return base32(random_bytes(20)); }
function totpUri(string $secret, string $email): string { return 'otpauth://totp/' . rawurlencode('House Check') . ':' . rawurlencode($email) . '?issuer=' . rawurlencode('House Check') . "&secret=$secret&algorithm=SHA1&digits=6&period=30"; }
function encryptTotp(string $secret): string { return encrypt($secret); }
/** RFC 6238: SHA-1, 6 digits, 30 seconds. */
function codeAt(string $secret, int $step): string {
  $h = hash_hmac('sha1', pack('J', $step), fromBase32($secret), true);
  $o = ord($h[19]) & 15;
  return str_pad((string) ((unpack('N', substr($h, $o, 4))[1] & 0x7FFFFFFF) % 1_000_000), 6, '0', STR_PAD_LEFT);
}

/** Accepts one step of clock drift. Each code works once, even for parallel requests. */
function consumeTotp(string $userId, string $code): bool {
  $enc = db()->get('users', $userId, ['totpSecretEnc'])['totpSecretEnc'] ?? null;
  if (!$enc) return false;
  $secret = decrypt($enc);
  $code = preg_replace('/[\s\p{Z}]/u', '', $code) ?? '';
  $now = intdiv(time(), 30);
  $step = null;
  foreach ([$now - 1, $now + 1, $now] as $s) if (hash_equals(codeAt($secret, $s), $code)) $step = $s;
  if ($step === null) return false;
  return db()->exec('UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)', [$step, $userId, $step]) === 1;
}
