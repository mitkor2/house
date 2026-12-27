import type { MetadataRoute } from 'next'
import { siteLink } from '@/server/addresses'

export const dynamic = 'force-dynamic'
/** /r and /z are not listed: crawlers must be able to read their noindex header. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/engineer', '/review', '/home', '/login', '/api/'] }, sitemap: siteLink('/sitemap.xml') }
}
