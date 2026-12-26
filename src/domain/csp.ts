/** Origin the browser is redirected to for private files, or null when the app serves them itself. */
export function storageOrigin(e: { STORAGE_DRIVER?: string; S3_ENDPOINT?: string; S3_REGION?: string }): string | null {
  if (e.STORAGE_DRIVER === 'local') return null
  return e.S3_ENDPOINT ? new URL(e.S3_ENDPOINT).origin : `https://s3.${e.S3_REGION || 'eu-central-1'}.amazonaws.com`
}
/** Only our own scripts run, and inline ones only with the nonce of this response. */
export function contentSecurityPolicy(o: { nonce: string; files: string | null; dev: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${o.nonce}'${o.dev ? " 'unsafe-eval'" : ''}`,
    // Widths and positions are set with style attributes.
    "style-src 'self' 'unsafe-inline'",
    // blob: photos still waiting on the device; data: the QR code of the second factor.
    `img-src 'self' blob: data:${o.files ? ` ${o.files}` : ''}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ')
}
