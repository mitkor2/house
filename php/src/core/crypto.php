<?php
namespace HC;

function hc_key(string $purpose): string { return hash_hkdf('sha256', cfg()['app_secret'], 32, $purpose, 'housecheck'); }
function b64url(string $b): string { return rtrim(strtr(base64_encode($b), '+/', '-_'), '='); }
/** 256-bit URL-safe token. Store only hash_token($token). */
function new_token(): string { return b64url(random_bytes(32)); }
function hash_token(string $token): string { return hash('sha256', $token); }
function hmac(string $purpose, string $data): string { return b64url(hash_hmac('sha256', $data, hc_key($purpose), true)); }
function hmac_valid(string $purpose, string $data, string $signature): bool { return hash_equals(hmac($purpose, $data), $signature); }
function encrypt(string $plain): string {
  $iv = random_bytes(12);
  $data = openssl_encrypt($plain, 'aes-256-gcm', hc_key('encrypt'), OPENSSL_RAW_DATA, $iv, $tag);
  return base64_encode($iv . $tag . $data);
}
function decrypt(string $blob): string {
  $b = base64_decode($blob);
  $p = openssl_decrypt(substr($b, 28), 'aes-256-gcm', hc_key('encrypt'), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16));
  return $p === false ? throw new \RuntimeException('cannot decrypt') : $p;
}
/** Request tracking link: derived, so e-mails can be built later without storing the token. */
function track_token(string $requestId): string { return hmac('track', $requestId); }
