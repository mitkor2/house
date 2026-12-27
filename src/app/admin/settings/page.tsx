import type { Metadata } from 'next'
import Link from 'next/link'
import { approvals } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import { requirePage } from '@/server/auth/session'
import { currentChecklist } from '@/server/config/checklist'
import { db } from '@/server/db'
import { getSetting } from '@/server/settings'

export const metadata: Metadata = { title: 'Настройки' }

export default async function Page() {
  await requirePage('admin')
  const [version, company, teamEmail, retention, unpriced, engineers] = await Promise.all([
    currentChecklist(), getSetting('company'), getSetting('teamEmail'), getSetting('retentionMonths'),
    db.package.findMany({ where: { active: true, priceRules: { none: {} } }, select: { name: true }, orderBy: { sortOrder: 'asc' } }),
    db.user.count({ where: { active: true, roles: { some: { role: 'engineer' } } } }),
  ])
  const checklist = version && parseChecklist(version.content)
  const waiting = checklist ? approvals(checklist).filter((a) => !a.approved).length : 0
  const rules = checklist ? checklist.rules.filter((r) => !r.confirmed).length : 0
  const open = ([
    retention === null && ['/company', 'Няма срок за пазене на данни', 'Личните данни се пазят безсрочно, докато не въведете срок.'],
    Object.values(company).some((v) => !v) && ['/company', 'Данните на фирмата са непълни', 'Празните полета излизат като „за попълване“ в общите условия.'],
    !teamEmail && ['/company', 'Няма общ имейл на екипа', 'Новите заявки отиват до имейлите на активните админи.'],
    engineers === 0 && ['/people', 'Няма активен инженер', 'Не може да се потвърди час за оглед.'],
    unpriced.length > 0 && ['/prices', `Без цена: ${unpriced.map((p) => p.name).join(', ')}`, 'На сайта пише „По запитване“.'],
    waiting > 0 && ['/checklist', `За одобрение във въпросника: ${waiting}`, 'Не се ползват в оглед, докато не ги включите.'],
    rules > 0 && ['/checklist', `Непотвърдени норми: ${rules}`, 'Правилата работят, но нормата не се цитира в доклада.'],
  ] as (false | [string, string, string])[]).filter((x) => x !== false)
  return (
    <>
      <h1 className="text-2xl sm:text-3xl">Настройки</h1>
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
