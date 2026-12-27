import type { Metadata } from 'next'
import Link from 'next/link'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Button, ButtonLink, Field, inputClass, PageHead } from '@/components/ui'
import { formatPhone, normalizePhone } from '@/domain/phone'
import { formatDate } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'

export const metadata: Metadata = { title: 'Клиенти' }
const PER_PAGE = 50
const query = z.object({ q: z.string().trim().max(100).catch(''), page: z.coerce.number().int().min(1).max(10_000).catch(1), erased: z.literal('1').optional().catch(undefined) })

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePage('admin')
  const { q, page, erased } = query.parse(await searchParams)
  // "0877 190" typed from memory: compare digits, with the leading 0 replaced by the country code.
  const digits = q.replace(/\D/g, '').replace(/^0+/, '')
  const phone = normalizePhone(q)
  const where = {
    ...(erased ? {} : { anonymizedAt: null }),
    ...(q ? { OR: [
      { name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } },
      ...(phone ? [{ phone }] : digits.length >= 3 && !/\p{L}/u.test(q) ? [{ phone: { contains: digits } }] : []),
    ] } : {}),
  }
  const [clients, total] = await Promise.all([
    db.client.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE,
      select: { id: true, name: true, phone: true, email: true, anonymizedAt: true, createdAt: true, _count: { select: { requests: true } }, requests: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
    }),
    db.client.count({ where }),
  ])
  const pages = Math.max(1, Math.ceil(total / PER_PAGE))
  const href = (n: number) => `/admin/clients?${new URLSearchParams({ ...(q ? { q } : {}), ...(erased ? { erased } : {}), page: String(n) })}`
  return (
    <StaffShell user={user} wide>
      <div className="space-y-6">
        <PageHead title="Клиенти" />
        <form className="grid gap-3 sm:flex sm:items-end" role="search">
          <div className="sm:w-96"><Field id="q" label="Име, телефон или имейл"><input id="q" name="q" type="search" defaultValue={q} maxLength={100} className={inputClass} /></Field></div>
          <Button type="submit" className="mb-1.5">Търси</Button>
          <label className="mb-1.5 flex min-h-12 items-center gap-3"><input type="checkbox" name="erased" value="1" defaultChecked={!!erased} className="size-6 shrink-0 accent-navy" />Покажи и изтритите</label>
        </form>
        <p role="status">{total === 0 ? (q ? 'Няма клиент с тези данни.' : 'Още няма клиенти.') : `Клиенти: ${total}`}</p>
        <ul className="divide-y divide-line rounded-card border border-line bg-white shadow-card empty:hidden">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/clients/${c.id}`} className="grid min-h-12 gap-x-6 gap-y-0.5 p-4 hover:bg-warm md:grid-cols-[2fr_1fr_2fr_auto_auto] md:items-center">
                <span className="font-bold text-navy">{c.name}</span>
                {c.anonymizedAt ? <span className="md:col-span-2">Изтрити на {formatDate(c.anonymizedAt)}</span> : <><span>{formatPhone(c.phone)}</span><span className="break-all">{c.email ?? 'няма имейл'}</span></>}
                <span>Заявки: {c._count.requests}</span>
                <span>{c.requests[0] ? `Последна: ${formatDate(c.requests[0].createdAt)}` : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Страници" className="flex items-center gap-3">
            {page > 1 && <ButtonLink variant="secondary" href={href(page - 1)}>Назад</ButtonLink>}
            <span>Страница {page} от {pages}</span>
            {page < pages && <ButtonLink variant="secondary" href={href(page + 1)}>Напред</ButtonLink>}
          </nav>
        )}
      </div>
    </StaffShell>
  )
}
