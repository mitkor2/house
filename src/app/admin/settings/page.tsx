import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@/components/icons'
import { requirePage } from '@/server/auth/session'
import { openQuestions } from '@/server/pages/settings'
import { getSetting } from '@/server/settings'

export const metadata: Metadata = { title: 'Настройки' }

export default async function Page() {
  await requirePage('admin')
  const [{ waiting, rules, unpriced, engineers }, company, teamEmail, retention] = await Promise.all([
    openQuestions(), getSetting('company'), getSetting('teamEmail'), getSetting('retentionMonths'),
  ])
  const open = ([
    retention === null && ['/company', 'Няма срок за пазене на данни', 'Личните данни се пазят безсрочно, докато не въведете срок.'],
    Object.values(company).some((v) => !v) && ['/company', 'Данните на фирмата са непълни', 'Празните полета излизат като „за попълване“ в общите условия.'],
    !teamEmail && ['/company', 'Няма общ имейл на екипа', 'Новите заявки отиват до имейлите на активните админи.'],
    engineers === 0 && ['/people', 'Няма активен инженер', 'Не може да се потвърди час за оглед.'],
    unpriced.length > 0 && ['/prices', `Без цена: ${unpriced.join(', ')}`, 'На сайта пише „По запитване“.'],
    waiting > 0 && ['/checklist', `За одобрение във въпросника: ${waiting}`, 'Не се ползват в оглед, докато не ги включите.'],
    rules > 0 && ['/checklist', `Непотвърдени норми: ${rules}`, 'Правилата работят, но нормата не се цитира в доклада.'],
  ] as (false | [string, string, string])[]).filter((x) => x !== false)
  return (
    <>
      <h1 className="text-2xl sm:text-3xl">Настройки</h1>
      <nav aria-label="Справки" className="mt-5 grid gap-3 sm:grid-cols-3">
        {([['/admin/clients', 'Клиенти', 'people'], ['/admin/partners', 'Партньори', 'handshake'], ['/admin/stats', 'Отчет', 'chart']] as const).map(([href, label, icon]) => (
          <Link key={href} href={href} className="flex min-h-14 items-center gap-3 rounded-card border border-line bg-white px-4 font-semibold text-navy shadow-card transition-shadow duration-150 hover:shadow-lift"><Icon name={icon} className="size-5 text-sand-dark" />{label}</Link>
        ))}
      </nav>
      <h2 className="mt-8 text-lg">Чака Вашето решение</h2>
      {open.length === 0 ? <p className="mt-2">Всичко е попълнено.</p> : (
        <ul className="mt-3 overflow-hidden rounded-card border border-line bg-white shadow-card">
          {open.map(([href, title, text]) => (
            <li key={title} className="border-b border-line last:border-b-0">
              <Link href={`/admin/settings${href}`} className="block px-5 py-4 hover:bg-warm"><span className="block font-semibold text-navy">{title}</span>{text}</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
