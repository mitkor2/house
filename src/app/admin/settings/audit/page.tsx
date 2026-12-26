import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonClass, inputClass } from '@/components/ui'
import { formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { ACTION_LABEL, ENTITY_LABEL } from './labels'

export const metadata: Metadata = { title: 'Дневник' }
const PAGE = 50

/** Read only: the table refuses updates and deletes as well. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePage('admin')
  const q = await searchParams
  const before = typeof q.before === 'string' && /^\d{1,18}$/.test(q.before) ? BigInt(q.before) : null
  const entity = typeof q.entity === 'string' && q.entity in ENTITY_LABEL ? q.entity : ''
  const rows = await db.auditLog.findMany({ where: { ...(before ? { id: { lt: before } } : {}), ...(entity ? { entity } : {}) }, orderBy: { id: 'desc' }, take: PAGE + 1 })
  const page = rows.slice(0, PAGE)
  const actors = new Map((await db.user.findMany({ where: { id: { in: [...new Set(page.flatMap((r) => r.actorId ?? []))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
  const numbers = new Map((await db.request.findMany({ where: { id: { in: page.filter((r) => r.entity === 'request').flatMap((r) => r.entityId ?? []) } }, select: { id: true, number: true } })).map((r) => [r.id, r.number]))
  const link = (p: Record<string, string>) => `/admin/settings/audit?${new URLSearchParams({ ...(entity ? { entity } : {}), ...p })}`
  return (
    <div>
      <h1 className="text-2xl">Дневник</h1>
      <p className="mt-2">Кой какво е променил. Записите не се трият и не се редактират.</p>
      <form className="mt-5 flex flex-wrap items-end gap-3">
        <label className="font-semibold text-navy">Покажете<select name="entity" defaultValue={entity} className={inputClass}><option value="">Всичко</option>{Object.entries(ENTITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button className={buttonClass('secondary')}>Филтрирайте</button>
      </form>
      {page.length === 0 ? <p className="mt-6">Няма записи.</p> : (
        <div className="relative mt-5 overflow-x-auto rounded-card border border-line bg-white">
          <table className="w-full min-w-[40rem] text-left">
            <thead><tr className="border-b border-line text-navy"><th className="px-4 py-3">Кога</th><th className="px-4 py-3">Кой</th><th className="px-4 py-3">Какво</th><th className="px-4 py-3">Подробности</th></tr></thead>
            <tbody>
              {page.map((r) => (
                <tr key={String(r.id)} className="border-b border-line align-top last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{r.actorId ? (actors.get(r.actorId) ?? 'Изтрит профил') : 'Системата'}</td>
                  <td className="px-4 py-3"><span className="font-semibold text-navy">{ACTION_LABEL[r.action] ?? r.action}</span><span className="block text-sm">{ENTITY_LABEL[r.entity] ?? r.entity}{r.entityId && numbers.has(r.entityId) ? ` ${numbers.get(r.entityId)}` : ''}</span></td>
                  <td className="break-words px-4 py-3 text-sm">{Object.entries((r.details ?? {}) as Record<string, unknown>).map(([k, v]) => <span key={k} className="block">{k}: {Array.isArray(v) ? v.join(', ') : String(v)}</span>)}{r.entity === 'setting' && r.entityId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-5 flex justify-between gap-4">
        {before ? <Link href={link({})} className={buttonClass('secondary')}>Най-новите</Link> : <span />}
        {rows.length > PAGE && <Link href={link({ before: String(page.at(-1)!.id) })} className={buttonClass('secondary')}>По-стари</Link>}
      </div>
    </div>
  )
}
