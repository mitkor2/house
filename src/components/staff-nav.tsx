'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './icons'
import { cx } from './ui'

export type NavLink = { href: string; label: string; icon: IconName }

/** The longest address that contains this page, so „Днес“ (/admin) is not active on /admin/requests. */
const activeHref = (links: NavLink[], path: string) =>
  links.map((l) => l.href).filter((h) => path === h || (h !== '/admin' && path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0]

const TAB = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-semibold -outline-offset-3'

/** One list of links: a column on a wide screen, a bar at the bottom of a phone with the rest behind „Още“. */
export function StaffNav({ links }: { links: NavLink[] }) {
  const path = usePathname()
  const active = activeHref(links, path)
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === path
  const more = useRef<HTMLButtonElement>(null)
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpenAt(null); more.current?.focus() } }
    const away = (e: PointerEvent) => { if (!nav.current?.contains(e.target as Node)) setOpenAt(null) }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', away)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', away) }
  }, [open])
  const main = links.length > 5 ? links.slice(0, 4) : links
  const rest = links.slice(main.length)
  const inRest = rest.some((l) => l.href === active)
  const item = (l: NavLink, tab: boolean) => {
    const here = l.href === active
    return (
      <Link
        key={l.href} href={l.href} aria-current={here ? 'page' : undefined} onClick={() => setOpenAt(null)}
        className={cx(
          tab ? TAB : 'flex min-h-12 items-center gap-3 rounded-lg px-3 font-semibold',
          'transition-colors duration-150 lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-base',
          here ? 'bg-white/12 text-white lg:shadow-[inset_3px_0_0_var(--color-sand-light)]' : 'text-white/85 hover:bg-white/8 hover:text-white',
        )}
      >
        <Icon name={l.icon} className={cx('size-6 lg:size-5', here && 'text-sand-light')} />{l.label}
      </Link>
    )
  }
  return (
    <nav
      ref={nav} aria-label="Основно меню"
      className={cx(
        'inset-x-0 bottom-0 z-30 bg-navy pb-[env(safe-area-inset-bottom)] max-lg:fixed max-lg:border-t max-lg:border-white/15 lg:flex lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-y-auto lg:px-3 lg:py-4',
        links.length < 2 && 'max-lg:hidden',
      )}
    >
      {rest.length > 0 && (
        <div id="more-links" className={cx('absolute inset-x-0 bottom-full grid grid-cols-2 gap-1 border-t border-white/15 bg-navy p-3 shadow-lift lg:hidden', !open && 'hidden')}>
          {open && rest.map((l) => item(l, false))}
        </div>
      )}
      <div className="flex lg:contents">
        {main.map((l) => item(l, true))}
        {rest.length > 0 && (
          <button ref={more} type="button" aria-expanded={open} aria-controls="more-links" onClick={() => setOpenAt(open ? null : path)} className={cx(TAB, 'lg:hidden', open || inRest ? 'bg-white/12 text-white' : 'text-white/85')}>
            <Icon name="more" className={cx('size-6', inRest && 'text-sand-light')} />Още
          </button>
        )}
      </div>
      <div className="hidden lg:contents">{rest.map((l) => item(l, false))}</div>
    </nav>
  )
}
