import type { Metadata } from 'next'
import { StaffShell } from '@/components/staff-shell'
import { Badge, ButtonLink, Card } from '@/components/ui'
import { CONTACT_ROLE_LABEL } from '@/domain/labels'
import { formatEuro } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { env } from '@/server/env'
import { CopyLink } from './forms'

export const metadata: Metadata = { title: 'Партньори' }

export default async function Page() {
  const user = await requirePage('admin')
  const partners = await db.partner.findMany({
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
    select: { id: true, code: true, name: true, kind: true, contact: true, discountCents: true, active: true, _count: { select: { requests: true } } },
  })
  return (
    <StaffShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-2xl sm:text-3xl">Партньори</h1><ButtonLink href="/admin/partners/new">Нов партньор</ButtonLink></div>
        {partners.length === 0 && <p>Още няма партньори. Всеки партньор получава код и личен линк, по който броим заявките му.</p>}
        <ul className="space-y-4">
          {partners.map((p) => (
            <li key={p.id}>
              <Card className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg">{p.name} {!p.active && <Badge>Изключен</Badge>}</h2>
                    <p>{CONTACT_ROLE_LABEL[p.kind as keyof typeof CONTACT_ROLE_LABEL] ?? p.kind}{p.contact ? `, ${p.contact}` : ''}</p>
                  </div>
                  <p className="text-navy"><strong className="text-xl">{p._count.requests}</strong> {p._count.requests === 1 ? 'заявка' : 'заявки'}</p>
                </div>
                <p>Код: <strong className="text-navy">{p.code}</strong>. Отстъпка: {p.discountCents === null ? 'няма' : formatEuro(p.discountCents)}.</p>
                <CopyLink url={new URL(`/?ref=${encodeURIComponent(p.code)}`, env().APP_URL).toString()} />
                <ButtonLink variant="quiet" href={`/admin/partners/${p.id}`} className="-ml-5">Редактирай</ButtonLink>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </StaffShell>
  )
}
