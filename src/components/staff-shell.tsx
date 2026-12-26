import Link from 'next/link'
import { logout } from '@/app/login/actions'
import { Logo } from '@/components/ui'
import type { SessionUser } from '@/server/auth/session'

/** Header with navigation for every signed-in screen. */
export function StaffShell({ user, children, wide }: { user: SessionUser; children: React.ReactNode; wide?: boolean }) {
  const admin = user.roles.includes('admin')
  const nav = [
    ...(admin
      ? [['/admin', 'Днес'], ['/admin/requests', 'Заявки'], ['/admin/schedule', 'График'], ['/admin/reports', 'Доклади'], ['/admin/clients', 'Клиенти'], ['/admin/partners', 'Партньори'], ['/admin/stats', 'Отчет'], ['/admin/settings', 'Настройки']]
      : []),
    ...(user.roles.includes('engineer') ? [['/engineer', 'Моите огледи']] : []),
    ...(user.roles.includes('reviewer') || admin ? [['/review', 'За проверка']] : []),
  ] as [string, string][]
  return (
    <div className="min-h-dvh bg-warm">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Към съдържанието</a>
      <header className="bg-navy text-white print:hidden">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-3">
          <Link href="/home"><Logo light className="h-9" /></Link>
          <form action={logout} className="flex items-center gap-3 text-sm">
            <Link href="/password" className="flex min-h-11 items-center underline-offset-4 hover:underline" aria-label="Смяна на парола"><span className="hidden sm:inline">{user.name}</span><span className="sm:hidden">Профил</span></Link>
            <button className="min-h-11 px-2 underline underline-offset-4">Изход</button>
          </form>
        </div>
        <nav aria-label="Основно меню" className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto px-2 pb-1">
          {nav.map(([href, label]) => (
            <Link key={href} href={href} className="min-h-11 shrink-0 whitespace-nowrap rounded px-3 py-2.5 font-semibold hover:bg-navy-soft">{label}</Link>
          ))}
        </nav>
      </header>
      <main id="main" className={`mx-auto px-4 py-6 ${wide ? 'max-w-[1400px]' : 'max-w-4xl'}`}>{children}</main>
    </div>
  )
}
