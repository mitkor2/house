import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Badge, Card } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { formatDate } from '@/domain/time'
import { formatScaled } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { DeletePartner, PartnerForm } from '../forms'

export const metadata: Metadata = { title: 'Партньор' }
const SHOWN = 50

/** /admin/partners/new creates, /admin/partners/<id> edits. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage('admin')
  const { id } = await params
  const partner = id !== 'new' && z.uuid().safeParse(id).success
    ? await db.partner.findUnique({
      where: { id },
      select: {
        id: true, name: true, code: true, kind: true, contact: true, discountCents: true, active: true, _count: { select: { requests: true } },
        requests: { orderBy: { createdAt: 'desc' }, take: SHOWN, select: { id: true, number: true, status: true, createdAt: true } },
      },
    }) : null
  if (id !== 'new' && !partner) notFound()
  return (
    <StaffShell user={user}>
      <div className="space-y-6">
        <Link href="/admin/partners" className="inline-flex min-h-12 items-center text-navy underline underline-offset-4">Към всички партньори</Link>
        <h1 className="text-2xl sm:text-3xl">{partner?.name ?? 'Нов партньор'}</h1>
        <Card>
          <PartnerForm partner={partner && { id: partner.id, name: partner.name, code: partner.code, kind: partner.kind, contact: partner.contact ?? '', discount: partner.discountCents === null ? '' : formatScaled(partner.discountCents, 2), active: partner.active }} />
        </Card>
        {partner && (
          <section className="space-y-3" aria-labelledby="requests">
            <h2 id="requests" className="text-xl">Заявки ({partner._count.requests})</h2>
            {partner._count.requests === 0 && <><p>Няма заявки по линка на партньора.</p><DeletePartner id={partner.id} /></>}
            <ul className="divide-y divide-line rounded-card border border-line bg-white empty:hidden">
              {partner.requests.map((r) => <li key={r.id}><Link href={`/admin/requests/${r.id}`} className="flex min-h-12 flex-wrap items-center gap-3 p-3 hover:bg-warm"><strong className="text-navy">{r.number}</strong><Badge>{STATUS_LABEL[r.status]}</Badge>{formatDate(r.createdAt)}</Link></li>)}
            </ul>
            {partner._count.requests > SHOWN && <p>Показани са последните {SHOWN}.</p>}
          </section>
        )}
      </div>
    </StaffShell>
  )
}
