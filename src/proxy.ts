import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { contentSecurityPolicy, storageOrigin } from '@/domain/csp'

/** Content-Security-Policy for pages. Next reads the nonce from the request header and puts it on its own scripts. */
export function proxy(req: NextRequest) {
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
