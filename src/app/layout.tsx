import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

const manrope = localFont({
  variable: '--font-manrope',
  display: 'swap',
  src: [
    { path: './fonts/ManropeBG-Regular.ttf', weight: '400' },
    { path: './fonts/ManropeBG-SemiBold.ttf', weight: '600' },
    { path: './fonts/ManropeBG-Bold.ttf', weight: '700' },
  ],
})
export const metadata: Metadata = {
  title: { default: 'House Check', template: '%s | House Check' },
  description: 'Независим технически оглед на жилище преди покупка.',
  icons: { icon: '/brand/mark.png' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0B2239' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bg" className={manrope.variable}>
      <body>{children}</body>
    </html>
  )
}
