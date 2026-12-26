import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Notice } from '@/components/ui'
import { currentUser } from '@/server/auth/session'
import LoginLayout from '../login/layout'
import { PasswordForm } from './form'

export const metadata: Metadata = { title: 'Смяна на парола', robots: { index: false } }
export default async function Page() {
  const user = await currentUser()
  if (!user) redirect('/login')
  return (
    <LoginLayout>
      <h1 className="mb-6 text-2xl">Смяна на парола</h1>
      {user.mustChangePassword && <div className="mb-6"><Notice>Паролата Ви е временна. Изберете своя, за да продължите.</Notice></div>}
      <PasswordForm />
    </LoginLayout>
  )
}
