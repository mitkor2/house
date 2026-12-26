import type { Metadata, Viewport } from 'next'
import { manrope } from './font'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'House Check', template: '%s | House Check' },
  description: 'Независим технически оглед на жилище преди покупка.',
  icons: { icon: '/icons/icon-192.png' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0B2239' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bg" className={manrope.variable}>
      <body>{children}</body>
    </html>
  )
}
