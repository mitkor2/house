import { StaffShell } from '@/components/staff-shell'
import { requirePage } from '@/server/auth/session'
import { SettingsNav } from './nav'

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePage('admin')
  return (
    <StaffShell user={user} wide>
      <div className="gap-10 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
        <SettingsNav />
        <div className="min-w-0 max-w-4xl">{children}</div>
      </div>
    </StaffShell>
  )
}
