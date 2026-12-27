'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, type IconName } from './icons'
import { cx } from './ui'

export type NavLink = { href: string; label: string; icon: IconName; /** Pages reached from this one. */ also?: string[] }

const isHere = (l: NavLink, path: string) => [l.href, ...(l.also ?? [])].some((h) => path === h || path.startsWith(`${h}/`))

/** Up to five links: a column on a wide screen, a bar at the bottom of a phone. */
export function StaffNav({ links }: { links: NavLink[] }) {
  const path = usePathname()
  return (
    <nav
      aria-label="Основно меню"
      className={cx(
        'inset-x-0 bottom-0 z-30 flex bg-navy pb-[env(safe-area-inset-bottom)] max-lg:fixed max-lg:border-t max-lg:border-white/15 lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-y-auto lg:px-3 lg:py-4',
        links.length < 2 && 'max-lg:hidden',
      )}
    >
      {links.map((l) => {
        const here = isHere(l, path)
        return (
          <Link
            key={l.href} href={l.href} aria-current={here ? 'page' : undefined}
            className={cx(
              'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-xs font-semibold leading-tight -outline-offset-3 transition-colors duration-150 lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-base',
              here ? 'bg-white/12 text-white lg:shadow-[inset_3px_0_0_var(--color-sand-light)]' : 'text-white/85 hover:bg-white/8 hover:text-white',
            )}
          >
            <Icon name={l.icon} className={cx('size-6 lg:size-5', here && 'text-sand-light')} />{l.label}
          </Link>
        )
      })}
    </nav>
  )
}
