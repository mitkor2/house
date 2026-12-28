import type { Metadata } from 'next'
import { OfflineRoot } from '@/client/inspection/offline-root'
import { APP_METADATA } from '@/components/app-metadata'
import { requirePage } from '@/server/auth/session'

export const metadata: Metadata = APP_METADATA
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePage('engineer')
  return <OfflineRoot userId={user.id}>{children}</OfflineRoot>
}
