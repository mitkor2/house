import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { currentUser } from '@/server/auth/session'
import { InstallApp } from '@/components/install-app'
import { LoginForm } from './form'

export const metadata: Metadata = { title: 'Вход', robots: { index: false } }
export default async function Page() {
  if (await currentUser()) redirect('/home')
  return (<><h1 className="mb-6 text-2xl">Вход за екипа</h1><LoginForm /><div className="mt-4"><InstallApp look="link" /></div></>)
}
