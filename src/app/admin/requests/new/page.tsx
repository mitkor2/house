import type { Metadata } from 'next'
import { StaffShell } from '@/components/staff-shell'
import { BackLink, Card, PageHead } from '@/components/ui'
import { requirePage } from '@/server/auth/session'
import { NewRequestForm } from './new-request-form'

export const metadata: Metadata = { title: 'Нова заявка' }

export default async function Page() {
  const user = await requirePage('admin')
  return (
    <StaffShell user={user}>
      <BackLink href="/admin/requests">Към заявките</BackLink>
      <PageHead title="Нова заявка от обаждане" sub="Запишете кой се обажда. Адреса, пакета и часа попълвате на следващия екран." />
      <Card className="mt-5 max-w-xl"><NewRequestForm /></Card>
    </StaffShell>
  )
}
