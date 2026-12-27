<?php
namespace HC\domain\csp;
use function HC\origin_of;

/** Origin the browser is redirected to for private files, or null when the app serves them itself. @param array $e {STORAGE_DRIVER?, S3_ENDPOINT?, S3_REGION?} */
function storageOrigin(array $e): ?string {
  if (($e['STORAGE_DRIVER'] ?? null) === 'local') return null;
  return ($e['S3_ENDPOINT'] ?? '') ? origin_of($e['S3_ENDPOINT']) : 'https://s3.' . (($e['S3_REGION'] ?? '') ?: 'eu-central-1') . '.amazonaws.com';
}
/** Only our own script files run: this copy has no inline scripts at all, so no nonce is needed. @param array $o {files: ?string} */
function contentSecurityPolicy(array $o): string {
  return implode('; ', [
    "default-src 'self'", "script-src 'self'",
    // Widths and positions are set with style attributes.
    "style-src 'self' 'unsafe-inline'",
    // blob: photos still waiting on the device; data: the QR code of the second factor.
    "img-src 'self' blob: data:" . ($o['files'] ? " {$o['files']}" : ''),
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ]);
}
