import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo, Ruler } from '@/components/ui'
import { formatDays, internationalPhone } from '@/domain/site'
import { siteLink } from '@/server/addresses'
import { siteSettings } from '@/server/site/data'
import { Book, byPhone } from './book'
import { RefKeeper } from './ref-keeper'

/** Prices and contacts come from the database, so nothing here is fixed at build time. */
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const title = 'House Check: технически оглед преди покупка на жилище'
  const description = 'Независим технически оглед на апартамент или къща в София, Софийска област и близките региони. Писмен доклад с препоръки, проверен от втори експерт.'
  return {
    metadataBase: new URL(siteLink('/')),
    title: { absolute: title, template: '%s | House Check' },
    description,
    openGraph: { type: 'website', locale: 'bg_BG', siteName: 'House Check', title, description, images: ['/brand/logo.png'] },
    formatDetection: { telephone: false },
  }
}

const NAV = [['/#paketi', 'Пакети и цени'], ['/#kak-protica', 'Как протича'], ['/primeren-doklad', 'Примерен доклад'], ['/#vaprosi', 'Въпроси']] as const

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { phone, company, hours } = await siteSettings()
  const tel = <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center whitespace-nowrap font-semibold text-navy underline-offset-4 hover:underline">{internationalPhone(phone)}</a>
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <RefKeeper />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Към съдържанието</a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/" className="shrink-0"><Logo className="h-11 sm:h-14" /></Link>
          <nav aria-label="Основно меню" className="hidden gap-7 lg:flex">
            {NAV.map(([href, label]) => <Link key={href} href={href} className="py-3 text-navy underline-offset-4 hover:underline">{label}</Link>)}
          </nav>
          <div className="flex items-center gap-6">
            {tel}
            <div className="hidden md:block"><Book /></div>
          </div>
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="mt-20 bg-navy text-white print:hidden">
        <Ruler className="opacity-60" />
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3">
          <div className="space-y-4">
            <Logo light className="h-12" />
            <p className="max-w-xs text-sm">Независим технически оглед на жилище преди покупка.</p>
          </div>
          <div>
            <p className="font-semibold">Контакт</p>
            <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center text-lg font-semibold underline-offset-4 hover:underline">{internationalPhone(phone)}</a>
            {company.email && <a href={`mailto:${company.email}`} className="flex min-h-12 items-center underline-offset-4 hover:underline">{company.email}</a>}
            <p className="text-sm first-letter:uppercase">{formatDays(hours.days)}, от {hours.from} до {hours.to}</p>
          </div>
          <ul>
            {[...NAV, ...(byPhone() ? [] : [['/poveritelnost', 'Поверителност'], ['/obshti-uslovia', 'Общи условия']])].map(([href, label]) => (
              <li key={href}><Link href={href!} className="inline-flex min-h-12 items-center underline-offset-4 hover:underline">{label}</Link></li>
            ))}
          </ul>
        </div>
      </footer>
    </div>
  )
}
