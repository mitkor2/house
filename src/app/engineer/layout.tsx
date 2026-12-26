import type { Metadata } from 'next'
import { OfflineRoot } from '@/client/inspection/offline-root'
import { requirePage } from '@/server/auth/session'

export const metadata: Metadata = {
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'House Check' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePage('engineer')
  return <OfflineRoot userId={user.id}>{children}</OfflineRoot>
}
