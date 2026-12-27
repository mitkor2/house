import type { Metadata } from 'next'
import { Icon } from '@/components/icons'
import { StaffShell } from '@/components/staff-shell'
import { Button, ButtonLink, cx, Empty, inputClass, PageHead, Segmented } from '@/components/ui'
import { filtersSchema, REQUEST_TABS, type RequestTab } from '@/domain/request-filters'
import { requirePage } from '@/server/auth/session'
import { listRequests, recentRequestIds, requestCounts } from '@/server/requests/list'
import { RequestCard } from './ui'
import { NewRequestWatcher } from './watcher'

export const metadata: Metadata = { title: 'Заявки' }

const EMPTY: Record<RequestTab, string> = { call: 'Няма заявки за обаждане.', visits: 'Няма насрочени огледи.', all: 'Няма намерени заявки.' }

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePage('admin')
  const f = filtersSchema.parse(Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined])))
  const now = new Date()
  const [{ rows, total, page, pages }, counts, knownIds] = await Promise.all([listRequests(f, now), requestCounts(), recentRequestIds()])
  const href = (page: number) => `/admin/requests?${new URLSearchParams({ ...(f.q ? { q: f.q } : { tab: f.tab }), page: String(page) })}`
  return (
    <StaffShell user={user} wide>
      <PageHead title="Заявки"><ButtonLink href="/admin/requests/new" className="min-h-14 w-full sm:w-auto"><Icon name="plus" />Нова заявка от обаждане</ButtonLink></PageHead>
      <div className="mb-3 mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented label="Списък" items={(Object.keys(REQUEST_TABS) as RequestTab[]).map((tab) => ({
          href: tab === 'call' ? '/admin/requests' : `/admin/requests?tab=${tab}`, label: `${REQUEST_TABS[tab].label}${tab === 'all' ? '' : ` (${counts[tab]})`}`, on: !f.q && tab === f.tab,
        }))} />
        {/* The key rebuilds the uncontrolled field when the search changes through a link. */}
        <form key={f.q} action="/admin/requests" role="search" className="flex gap-2 lg:w-[26rem]">
          <span className="relative block min-w-0 flex-1"><Icon name="search" className="pointer-events-none absolute left-3.5 top-3.5 size-5 text-ink" /><input name="q" type="search" aria-label="Търсене" defaultValue={f.q} placeholder="Име, телефон или адрес" className={cx(inputClass, '!pl-11')} /></span>
          <Button type="submit" variant="secondary">Търси</Button>
        </form>
      </div>
      <NewRequestWatcher knownIds={knownIds} />
      {f.q && <p className="mb-3">Намерени: {total}</p>}
      {total === 0 ? <Empty icon={f.q ? 'search' : 'inbox'}>{EMPTY[f.tab]}</Empty> : (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{rows.map((r) => <li key={r.id}><RequestCard r={r} now={now} showStatus={f.tab === 'all'} /></li>)}</ul>
      )}
      {rows.length < total && pages === 1 && <p className="mt-3 text-sm">Показани са {rows.length} от {total}. Другите ще намерите с търсене.</p>}
      {pages > 1 && (
        <nav aria-label="Страници" className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? <ButtonLink variant="secondary" href={href(page - 1)}>Назад</ButtonLink> : <span />}
          <span>Страница {page} от {pages}</span>
          {page < pages ? <ButtonLink variant="secondary" href={href(page + 1)}>Напред</ButtonLink> : <span />}
        </nav>
      )}
    </StaffShell>
  )
}
