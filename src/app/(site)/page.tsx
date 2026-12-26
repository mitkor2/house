import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { cx, Ruler } from '@/components/ui'
import { NOT_A_CERTIFICATE } from '@/domain/labels'
import { formatDays, formatRate, fromPrice, internationalPhone, tierLabel } from '@/domain/site'
import { formatEuro } from '@/domain/units'
import { publicPackages, siteSettings } from '@/server/site/data'
import { Book, byPhone } from './book'
import { SAMPLE } from './sample'
import { SampleCounts, SampleFinding } from './sample-parts'

export const metadata: Metadata = { alternates: { canonical: '/' } }

const CHECKED = [
  ['Конструкция и влага', 'Видими пукнатини, деформации и следи от влага по стени, тавани и подове.'],
  ['Инсталации', 'Видимите части на електричеството, водопровода, отоплението и вентилацията.'],
  ['Дограма и врати', 'Състояние, уплътнения и дали се отварят свободно.'],
  ['Размери', 'Височини, широчини и парапети. Сравняваме ги с проекта, ако го имате.'],
] as const
const STEPS = [
  ['Заявявате', 'Попълвате кратка форма в четири стъпки.'],
  ['Обаждаме се', 'Уточняваме адреса, достъпа и точния час. Часът е запазен, когато го потвърдим.'],
  ['Инженер прави оглед', 'Проверява стая по стая, мери и снима.'],
  ['Втори експерт проверява', 'Докладът не излиза, преди друг човек да го прегледа.'],
  ['Получавате доклада', 'На следващия ден, с личен линк. Отваря се на телефон и се сваля като PDF.'],
] as const
/** The same steps when requests are taken only by phone. */
const PHONE_STEPS = [
  ['Обаждате се', 'Казвате ни какъв е имотът и докога Ви трябва отговор.'],
  ['Уговаряме часа', 'Уточняваме адреса, достъпа и точния час.'],
  STEPS[2],
  STEPS[3],
  ['Получавате доклада', 'На следващия ден, като PDF.'],
] as const
const FAQ = [
  ['Докладът сертификат ли е?', `${NOT_A_CERTIFICATE} Ако видим нещо, което иска специалист, пишем какъв.`],
  ['Червена констатация значи ли да се откажа?', 'Не. Значи, че има сериозен проблем. Казваме какво да направите и какъв специалист да потърсите. Решението е Ваше.'],
  ['Какво не виждате?', 'Скритите инсталации и зоните зад мебелите. Не разглобяваме и не местим мебели. Каквото не е проверено, стои в доклада като непроверено, с причина.'],
  ['Кой получава доклада?', 'Само Вие. Брокер, агенция или кредитен консултант го виждат, ако Вие им го споделите.'],
  ['Имотът е извън София. Идвате ли?', 'Работим в София, Софийска област и близките региони. Ако сте по-далеч, подайте заявка и ще Ви кажем дали е възможно.'],
  ['Не знам кой пакет ми трябва.', 'Изберете „Не съм сигурен“ във формата. Ще Ви посъветваме по телефона.'],
  ['Плащам ли онлайн?', 'Не. Плащането уточняваме, когато се чуем.'],
] as const

export default async function Page() {
  const [packages, { phone, hours, vatRateBp }] = await Promise.all([publicPackages(), siteSettings()])
  const tel = internationalPhone(phone)
  const phoneOnly = byPhone()
  const steps = phoneOnly ? PHONE_STEPS : STEPS
  const faq = phoneOnly ? FAQ.map(([q, a]) => [q, a.replace('подайте заявка и ще Ви кажем', 'обадете се и ще Ви кажем').replace('Изберете „Не съм сигурен“ във формата. ', '')] as const) : FAQ
  return (
    <>
      <section className="border-b border-line bg-warm">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-14 pt-10 sm:py-20 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div>
            <h1 className="text-[2rem] leading-[1.12] sm:text-5xl">Технически оглед, преди да купите жилище</h1>
            <p className="mt-5 max-w-xl text-lg">Инженер проверява апартамента или къщата и описва видимото състояние. Получавате писмен доклад: какво видяхме, какво да направите и до кога.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Book className="px-8 text-lg" />
              <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center justify-center rounded-md px-4 text-lg font-semibold text-navy underline underline-offset-4">{tel}</a>
            </div>
            <p className="mt-6">Докладът е Ваш. Брокерът го вижда само ако Вие го споделите.</p>
          </div>
          <figure className="rounded-card border border-line bg-white">
            <Ruler />
            <div className="p-5 sm:p-7">
              <figcaption><h2 className="text-base font-semibold">Примерен доклад</h2></figcaption>
              <p className="mt-1 text-sm">{SAMPLE.property}</p>
              <div className="mt-5"><SampleCounts /></div>
              <SampleFinding f={SAMPLE.findings[0]} />
              <Link href="/primeren-doklad" className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Вижте целия пример</Link>
            </div>
          </figure>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20">
        <h2 className="text-3xl">Какво проверяваме</h2>
        <dl className="mt-8 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {CHECKED.map(([t, d]) => (
            <div key={t} className="border-t-2 border-sand pt-4"><dt className="text-lg font-semibold text-navy">{t}</dt><dd className="mt-2">{d}</dd></div>
          ))}
        </dl>
      </section>

      <section id="paketi" className="mx-auto max-w-6xl scroll-mt-6 px-4 pt-20">
        <h2 className="text-3xl">Пакети и цени</h2>
        <p className="mt-3 max-w-2xl">Цените са крайни, с {formatRate(vatRateBp)} ДДС. Цената в деня на {phoneOnly ? 'уговорката' : 'заявката'} не се променя по-късно.</p>
        <div className="mt-8 grid items-start gap-5 lg:grid-cols-3">
          {packages.map((p) => {
            const price = fromPrice(p.tiers)
            return (
              <article key={p.level} className={cx('flex h-full flex-col rounded-card border bg-white p-6', p.featured ? 'border-2 border-navy' : 'border-line')}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className="text-2xl">{p.name}</h3>{p.featured && <p className="text-sm font-semibold text-sand-dark">Основният ни пакет</p>}</div>
                <p className="mt-2 lg:min-h-[3.1rem]">{p.audience}</p>
                <p className="mt-5 text-2xl font-bold text-navy">{price ?? 'По запитване'}{price && <span className="text-base font-normal text-ink"> с ДДС</span>}</p>
                <p className="mt-1">{p.durationLabel}</p>
                <ul className="mt-5 space-y-2 border-t border-line pt-5">
                  {p.includes.map((x) => <li key={x} className="flex gap-3"><span aria-hidden className="mt-3 h-px w-4 shrink-0 bg-sand" />{x}</li>)}
                </ul>
                <div className="mt-auto pt-6">
                  <Book pack={p.level} variant={p.featured ? 'primary' : 'secondary'} className="w-full" label={`пакет ${p.name}`} />
                </div>
              </article>
            )
          })}
        </div>
        {packages.filter((p) => p.tiers.length > 1).map((p) => (
          <div key={p.level} className="mt-10">
            <h3 className="text-xl">{p.name}: цена според имота</h3>
            <dl className="mt-4 grid border-t border-line sm:grid-cols-2 sm:gap-x-12">
              {p.tiers.map((t) => <div key={tierLabel(t)} className="flex justify-between gap-4 border-b border-line py-3"><dt>{tierLabel(t)}</dt><dd className="whitespace-nowrap font-semibold text-navy">{formatEuro(t.grossCents)} с ДДС</dd></div>)}
            </dl>
          </div>
        ))}
        <p className="mt-8">Не сте сигурни кой е за Вас? {phoneOnly ? <a href={`tel:${phone}`} className="font-semibold text-navy underline underline-offset-4">Обадете се, ще Ви посъветваме.</a> : <Link href="/zayavi?paket=unsure" className="font-semibold text-navy underline underline-offset-4">Ще Ви посъветваме.</Link>}</p>
      </section>

      <section id="kak-protica" className="mx-auto max-w-6xl scroll-mt-6 px-4 pt-20">
        <h2 className="text-3xl">Как протича</h2>
        <ol className="mt-8 grid gap-8 lg:grid-cols-5 lg:gap-6">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-4 lg:block">
              <span aria-hidden className="w-8 shrink-0 text-3xl font-bold leading-none text-sand-dark">{i + 1}</span>
              <div><h3 className="text-lg lg:mt-4">{t}</h3><p className="mt-1.5">{d}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section id="vaprosi" className="mx-auto max-w-6xl scroll-mt-6 px-4 pt-20 lg:grid lg:grid-cols-[1fr_2fr] lg:gap-12">
        <h2 className="text-3xl">Въпроси и отговори</h2>
        <div className="mt-6 border-t border-line lg:mt-0">
          {faq.map(([q, a]) => (
            <details key={q} className="group border-b border-line">
              <summary className="flex min-h-14 list-none items-center justify-between gap-4 py-3 text-lg font-semibold text-navy [&::-webkit-details-marker]:hidden">
                {q}<span aria-hidden className="text-2xl font-normal text-sand-dark group-open:rotate-45">+</span>
              </summary>
              <p className="max-w-2xl pb-5">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section id="kontakt" className="mx-auto max-w-6xl px-4 pt-20">
        <div className="overflow-hidden rounded-card border border-line bg-warm md:grid md:grid-cols-[1.2fr_1fr]">
          <div className="px-5 py-10 sm:px-10">
          <h2 className="text-3xl">Да уговорим оглед</h2>
          <p className="mt-3 max-w-xl">{!phoneOnly && 'Подайте заявка по всяко време. '}По телефона сме на линия {formatDays(hours.days)}, от {hours.from} до {hours.to}.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Book className="px-8 text-lg" />
            <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center justify-center px-4 text-lg font-semibold text-navy underline underline-offset-4">{tel}</a>
          </div>
          </div>
          <Image src="/brand/building.jpg" alt="" width={439} height={920} unoptimized className="h-56 w-full object-cover md:h-80" />
        </div>
      </section>
    </>
  )
}
