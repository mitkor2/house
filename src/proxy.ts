import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { contentSecurityPolicy, storageOrigin } from '@/domain/csp'
import { otherHost } from '@/domain/hosts'

/** Content-Security-Policy for pages. Next reads the nonce from the request header and puts it on its own scripts. */
export function proxy(req: NextRequest) {
  const { APP_URL, SITE_URL } = process.env
  const move = APP_URL && req.method === 'GET' ? otherHost(req.headers.get('x-forwarded-host') ?? req.headers.get('host'), req.nextUrl.pathname, APP_URL, SITE_URL || undefined) : null
  if (move) return NextResponse.redirect(move + req.nextUrl.search, 307)
  const { STORAGE_DRIVER, S3_ENDPOINT, S3_REGION } = process.env
  const files = storageOrigin({ STORAGE_DRIVER, S3_ENDPOINT, S3_REGION })
  const csp = contentSecurityPolicy({ nonce: randomBytes(16).toString('base64'), files, dev: process.env.NODE_ENV === 'development' })
  const headers = new Headers(req.headers)
  headers.set('Content-Security-Policy', csp)
  const res = NextResponse.next({ request: { headers } })
  res.headers.set('Content-Security-Policy', csp)
  return res
}
/** Not for /api: a proxy buffers request bodies and would cut large photos short. Its own policy is in next.config.ts. */
export const config = { matcher: ['/((?!api/|_next/|brand/|icons/|sw\\.js|manifest\\.webmanifest).*)'] }
