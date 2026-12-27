import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonClass, inputClass } from '@/components/ui'
import { formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { auditRows } from '@/server/pages/settings'
import { ACTION_LABEL, auditDetails, ENTITY_LABEL } from './labels'

export const metadata: Metadata = { title: 'Дневник' }
const PAGE = 50

/** Read only: the table refuses updates and deletes as well. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePage('admin')
  const q = await searchParams
  const before = typeof q.before === 'string' && /^\d{1,18}$/.test(q.before) ? q.before : null
  const entity = typeof q.entity === 'string' && q.entity in ENTITY_LABEL ? q.entity : ''
  const { rows: page, older } = await auditRows({ before, entity, size: PAGE })
  const link = (p: Record<string, string>) => `/admin/settings/audit?${new URLSearchParams({ ...(entity ? { entity } : {}), ...p })}`
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl">Дневник</h1>
      <p className="mt-2">Кой какво е променил. Записите не се трият и не се редактират.</p>
      <form className="mt-5 flex flex-wrap items-end gap-3">
        <label className="font-semibold text-navy">Записи за<select name="entity" defaultValue={entity} className={inputClass}><option value="">Всичко</option>{Object.entries(ENTITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button className={buttonClass('secondary')}>Покажи</button>
      </form>
      {page.length === 0 ? <p className="mt-6">Няма записи.</p> : (
        <div className="mt-5 rounded-card border border-line bg-white shadow-card">
          {/* A phone shows the same rows one under another. */}
          <table className="block w-full text-left md:table">
            <thead className="hidden md:table-header-group"><tr className="border-b border-line text-navy"><th scope="col" className="px-4 py-3">Кога</th><th scope="col" className="px-4 py-3">Кой</th><th scope="col" className="px-4 py-3">Какво</th><th scope="col" className="px-4 py-3">Подробности</th></tr></thead>
            <tbody className="block md:table-row-group">
              {page.map((r) => (
                <tr key={r.id} className="block border-b border-line px-4 py-3 align-top last:border-b-0 md:table-row md:p-0">
                  <td className="block text-sm md:table-cell md:whitespace-nowrap md:px-4 md:py-3 md:text-base">{formatDateTime(r.createdAt)}</td>
                  <td className="block md:table-cell md:px-4 md:py-3">{r.actor}</td>
                  <td className="block md:table-cell md:px-4 md:py-3"><span className="font-semibold text-navy">{ACTION_LABEL[r.action] ?? r.action}</span><span className="block text-sm">{ENTITY_LABEL[r.entity] ?? r.entity}{r.number ? ` ${r.number}` : ''}</span></td>
                  <td className="block text-sm [overflow-wrap:anywhere] md:table-cell md:px-4 md:py-3">{auditDetails(r.entity, r.entityId, r.details).map((line) => <span key={line} className="block">{line}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-5 flex justify-between gap-4">
        {before ? <Link href={link({})} className={buttonClass('secondary')}>Най-новите</Link> : <span />}
        {older && <Link href={link({ before: page.at(-1)!.id })} className={buttonClass('secondary')}>По-стари</Link>}
      </div>
    </div>
  )
}
