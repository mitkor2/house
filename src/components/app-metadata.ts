import type { Metadata } from 'next'

/** What makes the staff screens installable. The pages for clients do not carry it. */
export const APP_METADATA: Metadata = {
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'House Check' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
}
