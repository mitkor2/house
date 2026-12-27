import Link from 'next/link'
import { logout } from '@/app/login/actions'
import { Icon } from '@/components/icons'
import { cx, Logo } from '@/components/ui'
import type { SessionUser } from '@/server/auth/session'
import { StaffNav, type NavLink } from './staff-nav'

const ADMIN: NavLink[] = [
  { href: '/admin', label: 'Днес', icon: 'today' }, { href: '/admin/requests', label: 'Заявки', icon: 'inbox' }, { href: '/admin/schedule', label: 'График', icon: 'calendar' },
  { href: '/admin/reports', label: 'Доклади', icon: 'report' }, { href: '/review', label: 'За проверка', icon: 'shield' }, { href: '/admin/clients', label: 'Клиенти', icon: 'people' },
  { href: '/admin/partners', label: 'Партньори', icon: 'handshake' }, { href: '/admin/stats', label: 'Отчет', icon: 'chart' }, { href: '/admin/settings', label: 'Настройки', icon: 'settings' },
]

/** Navigation for every signed-in screen: a column on the left, on a phone a bar at the bottom. */
export function StaffShell({ user, children, wide }: { user: SessionUser; children: React.ReactNode; wide?: boolean }) {
  const admin = user.roles.includes('admin')
  const nav: NavLink[] = [
    ...(admin ? ADMIN : []),
    ...(user.roles.includes('engineer') ? [{ href: '/engineer', label: 'Моите огледи', icon: 'home' } as const] : []),
    ...(user.roles.includes('reviewer') && !admin ? [{ href: '/review', label: 'За проверка', icon: 'shield' } as const] : []),
  ]
  return (
    <div className="min-h-dvh bg-page lg:pl-60">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Към съдържанието</a>
      <header className="flex items-center justify-between gap-4 bg-navy px-4 text-white lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:w-60 lg:flex-col lg:items-stretch lg:gap-0 lg:px-0 print:hidden">
        <Link href="/home" className="flex min-h-14 shrink-0 items-center lg:px-6 lg:pb-2 lg:pt-6"><Logo light className="h-9 lg:h-11" /></Link>
        <StaffNav links={nav} />
        <form action={logout} className="flex items-center gap-1 text-sm font-semibold lg:justify-between lg:border-t lg:border-white/15 lg:p-3">
          <Link href="/password" className="flex min-h-12 min-w-0 items-center gap-2 rounded-lg px-2 transition-colors duration-150 hover:bg-white/8"><Icon name="user" /><span className="hidden min-w-0 sm:inline [overflow-wrap:anywhere]">{user.name}</span><span className="sm:hidden">Профил</span><span className="sr-only">, смяна на парола</span></Link>
          <button className="flex min-h-12 items-center gap-2 rounded-lg px-2 transition-colors duration-150 hover:bg-white/8"><Icon name="logout" /><span className="lg:sr-only">Изход</span></button>
        </form>
      </header>
      <main id="main" className={cx('mx-auto px-4 lg:mx-0 py-6 sm:px-6 lg:py-8 xl:px-10', nav.length > 1 && 'max-lg:pb-28', wide ? 'max-w-[1440px]' : 'max-w-5xl')}>{children}</main>
    </div>
  )
}
