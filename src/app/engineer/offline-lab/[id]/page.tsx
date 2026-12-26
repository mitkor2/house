import { notFound } from 'next/navigation'
import { requirePage } from '@/server/auth/session'
import { Lab } from './lab'

/** Bare screen for tests/e2e/offline.spec.ts. Exists only when the server runs with OFFLINE_LAB=1; delete once the spec drives the real screens. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.OFFLINE_LAB !== '1') notFound()
  await requirePage('engineer')
  return (
    <main className="space-y-4 p-4">
      <Lab id={(await params).id} />
    </main>
  )
}
