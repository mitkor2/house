import type { MetadataRoute } from 'next'
import { siteLink } from '@/server/addresses'

export const dynamic = 'force-dynamic'
/** The legal drafts join once a lawyer has approved them. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/zayavi', '/primeren-doklad'].map((path) => ({ url: siteLink(path) }))
}
