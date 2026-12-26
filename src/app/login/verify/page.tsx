import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { pendingSession } from '@/server/auth/session'
import { CodeForm } from '../form'

export const metadata: Metadata = { title: 'Втора стъпка', robots: { index: false } }
export default async function Page() {
  const s = await pendingSession()
  if (!s) redirect('/login')
  if (!s.user.totpEnabledAt) redirect('/login/enroll')
  return (<><h1 className="mb-6 text-2xl">Втора стъпка</h1><CodeForm /></>)
}
