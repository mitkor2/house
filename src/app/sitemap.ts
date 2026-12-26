import type { MetadataRoute } from 'next'
import { env } from '@/server/env'

export const dynamic = 'force-dynamic'
/** The legal drafts join once a lawyer has approved them. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/zayavi', '/primeren-doklad'].map((path) => ({ url: new URL(path, env().APP_URL).toString() }))
}
