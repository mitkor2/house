'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { cx } from './ui'

/** The longest address that contains this page, so „Днес“ (/admin) is not active on /admin/requests. */
const activeHref = (links: [string, string][], path: string) =>
  links.map(([href]) => href).filter((h) => path === h || (h !== '/admin' && path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0]

export function StaffNav({ links }: { links: [string, string][] }) {
  const active = activeHref(links, usePathname())
  const nav = useRef<HTMLElement>(null)
  // On a phone the row scrolls sideways; keep the current page in view.
  useEffect(() => {
    const row = nav.current
    const el = row?.querySelector<HTMLElement>('[aria-current]')
    if (row && el) row.scrollLeft = el.offsetLeft - row.offsetLeft - (row.clientWidth - el.offsetWidth) / 2
  }, [active])
  return (
    <nav ref={nav} aria-label="Основно меню" className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto px-2">
      {links.map(([href, label]) => (
        <Link key={href} href={href} aria-current={href === active ? 'page' : undefined} className={cx('flex min-h-12 shrink-0 items-center whitespace-nowrap border-b-3 px-3 font-semibold -outline-offset-3 hover:bg-navy-soft', href === active ? 'border-sand-light' : 'border-transparent')}>{label}</Link>
      ))}
    </nav>
  )
}
