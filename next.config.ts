import type { NextConfig } from 'next'

// Forms are accepted only from the app's own address, also when a proxy hides it. TEST_ORIGIN: see src/server/env.ts.
const own = [process.env.APP_URL, process.env.SITE_URL, process.env.TEST_ORIGIN].flatMap((u) => (u ? [new URL(u).host] : []))

const config: NextConfig = {
  // Separate build dirs let several dev servers share one checkout.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  poweredByHeader: false,
  serverExternalPackages: ['@node-rs/argon2', 'sharp', 'pg', 'pg-boss', 'playwright', 'pino'],
  experimental: { serverActions: { bodySizeLimit: '2mb', allowedOrigins: own } },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
      { source: '/api/:path*', headers: [{ key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" }] },
      // Personal links must neither be indexed nor leak through Referer.
      ...['/r/:path*', '/z/:path*'].map((source) => ({
        source,
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      })),
    ]
  },
}
export default config
