import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Icon } from '@/components/icons'
import { buttonClass, cx, Logo, Notice, Ruler } from '@/components/ui'
import { PROPERTY_LABEL } from '@/domain/labels'
import { internationalPhone } from '@/domain/site'
import { formatDate, formatTime, toSofia } from '@/domain/time'
import { formatArea, formatEuro } from '@/domain/units'
import { enforceIp } from '@/server/rate-limit'
import { TRACK_STEPS, trackRequest } from '@/server/requests/track'
import { getSetting } from '@/server/settings'

export const metadata: Metadata = { title: 'Вашата заявка', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const phone = await getSetting('contactPhone')
  const allowed = await enforceIp('track-ip', 120, 600).then(() => true, () => false)
  const view = allowed ? await trackRequest((await params).token) : null
  if (allowed && !view) notFound()
  const rows = view && [
    ['Подадена', formatDate(view.submittedAt)],
    ['Имот', [PROPERTY_LABEL[view.property.type], view.property.areaDm2 ? formatArea(view.property.areaDm2) : null, view.property.place].filter(Boolean).join(', ')],
    ['Пакет', view.packageName ?? 'Ще го изберем заедно'],
    ['Крайна цена', view.grossCents === null ? 'По запитване' : `${formatEuro(view.grossCents)} с ДДС`],
  ]
  return (
    <div className="min-h-dvh bg-page">
      <header className="border-b border-line bg-white"><div className="mx-auto max-w-2xl px-4 py-3"><Link href="/"><Logo className="h-11" /></Link></div></header>
      <main className="mx-auto max-w-2xl px-4 py-10">
        {!view ? <Notice tone="warn">Твърде много опити. Опитайте отново след няколко минути.</Notice> : (
          <>
            <p>Заявка <strong className="text-navy">{view.number}</strong></p>
            <h1 className="mt-2 text-3xl">{view.title}</h1>
            <p className="mt-3 text-lg">{view.text}</p>
            {view.visit && (
              <section className="mt-8 overflow-hidden rounded-2xl border border-line bg-white shadow-lift">
                <Ruler />
                <div className="px-5 pb-6 pt-3 sm:px-7">
                  <h2 className="text-base font-semibold">Дата и час на огледа</h2>
                  <p className="mt-1 text-2xl font-bold text-navy first-letter:uppercase">{toSofia(view.visit.startsAt).toFormat('cccc, d MMMM yyyy')}</p>
                  <p className="text-2xl font-bold text-navy">{formatTime(view.visit.startsAt)} до {formatTime(view.visit.endsAt)}</p>
                </div>
              </section>
            )}
            {view.stage >= 0 && (
              <ol className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-card sm:p-7">
                {TRACK_STEPS.map((s, i) => {
                  const past = i < view.stage || view.stage === TRACK_STEPS.length - 1
                  const now = i === view.stage
                  return (
                    <li key={s} aria-current={now ? 'step' : undefined} className="relative flex gap-4 pb-6 last:pb-0">
                      {i < TRACK_STEPS.length - 1 && <span aria-hidden className={cx('absolute left-[9px] top-6 h-full w-0.5', i < view.stage ? 'bg-navy' : 'bg-line')} />}
                      <span aria-hidden className={cx('relative mt-0.5 size-5 shrink-0 rounded-full border-2', past || now ? 'border-navy' : 'border-control bg-white', past && 'bg-navy', now && !past && 'bg-white shadow-[inset_0_0_0_3px_#fff,inset_0_0_0_10px_var(--color-navy)]')} />
                      <span className={cx(now ? 'font-semibold text-navy' : past ? 'text-navy' : '')}>{s}<span className="sr-only">{past ? ', готово' : now ? ', сега' : ', предстои'}</span></span>
                    </li>
                  )
                })}
              </ol>
            )}
            <dl className="mt-6 rounded-2xl border border-line bg-white px-5 shadow-card sm:px-7">
              {rows!.map(([k, v]) => <div key={k} className="grid gap-x-6 border-b border-line py-3 last:border-0 sm:grid-cols-[10rem_1fr]"><dt>{k}</dt><dd className="font-semibold text-navy">{v}</dd></div>)}
            </dl>
          </>
        )}
        <a href={`tel:${phone}`} className={buttonClass('secondary', 'mt-8 w-full sm:w-auto')}><Icon name="phone" />Обадете се: {internationalPhone(phone)}</a>
      </main>
    </div>
  )
}
