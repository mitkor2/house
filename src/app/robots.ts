import type { MetadataRoute } from 'next'
import { env } from '@/server/env'

export const dynamic = 'force-dynamic'
/** /r and /z are not listed: crawlers must be able to read their noindex header. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/engineer', '/review', '/home', '/login', '/api/'] }, sitemap: new URL('/sitemap.xml', env().APP_URL).toString() }
}
