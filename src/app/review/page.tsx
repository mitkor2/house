import { StaffShell } from '@/components/staff-shell'
import { requirePage } from '@/server/auth/session'

export default async function Page() {
  const user = await requirePage('reviewer')
  return <StaffShell user={user}><h1 className="text-2xl">Скоро</h1></StaffShell>
}
