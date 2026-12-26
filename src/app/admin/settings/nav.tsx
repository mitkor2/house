'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { cx } from '@/components/ui'

const LINKS = [
  ['', 'Общ преглед'], ['/prices', 'Пакети и цени'], ['/work', 'Региони и време'], ['/people', 'Хора и роли'], ['/checklist', 'Въпросник'],
  ['/recommendations', 'Препоръки'], ['/messages', 'Съобщения'], ['/company', 'Фирма и доклад'], ['/audit', 'Дневник'],
] as const
export function SettingsNav() {
  const path = usePathname().replace('/admin/settings', '')
  const nav = useRef<HTMLElement>(null)
  // On a phone the row scrolls sideways; keep the current page in view.
  useEffect(() => { nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' }) }, [path])
  return (
    <nav ref={nav} aria-label="Настройки" className="mb-6 flex gap-1 overflow-x-auto border-b border-line pb-2 lg:mb-0 lg:block lg:border-b-0 lg:pb-0">
      {LINKS.map(([href, label]) => {
        const here = href ? path.startsWith(href) : path === ''
        return <Link key={href} href={`/admin/settings${href}`} aria-current={here ? 'page' : undefined} className={cx('flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-navy transition-colors duration-150', here ? 'bg-white font-bold shadow-card' : 'hover:bg-white/60')}>{label}</Link>
      })}
    </nav>
  )
}
