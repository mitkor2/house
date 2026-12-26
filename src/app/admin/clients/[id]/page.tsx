import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Badge, buttonClass, Card, Notice } from '@/components/ui'
import { CONTACT_ROLE_LABEL, PROPERTY_LABEL, STATUS_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { formatDate, formatDateTime } from '@/domain/time'
import { formatArea, formatEuro } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { EraseForm } from './erase-form'

export const metadata: Metadata = { title: 'Клиент' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage('admin')
  const id = z.uuid().safeParse((await params).id)
  const c = id.success && await db.client.findUnique({
    where: { id: id.data },
    select: {
      id: true, name: true, phone: true, email: true, createdAt: true, anonymizedAt: true,
      requests: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, number: true, status: true, createdAt: true, grossCents: true, contactRole: true, package: { select: { name: true } },
          property: { select: { type: true, city: true, district: true, address: true, areaDm2: true } },
          appointments: { where: { status: 'active' }, select: { startsAt: true, engineer: { select: { name: true } } } },
        },
      },
    },
  })
  if (!c) notFound()
  const open = c.requests.filter((r) => !['sent', 'closed', 'cancelled'].includes(r.status))
  return (
    <StaffShell user={user}>
      <div className="space-y-6">
        <Link href="/admin/clients" className="inline-flex min-h-12 items-center text-navy underline underline-offset-4">Към всички клиенти</Link>
        <div>
          <h1 className="text-2xl [overflow-wrap:anywhere] sm:text-3xl">{c.name}</h1>
          <p className="mt-1">Клиент от {formatDate(c.createdAt)}</p>
        </div>
        {c.anonymizedAt ? <Notice>Личните данни са изтрити на {formatDate(c.anonymizedAt)}. Остават номерата и датите на заявките за отчета.</Notice> : (
          <Card className="space-y-2">
            <p><a href={`tel:${c.phone}`} className="inline-flex min-h-12 items-center text-xl font-bold text-navy underline underline-offset-4">{formatPhone(c.phone)}</a></p>
            <p>{c.email ? <a href={`mailto:${c.email}`} className="inline-flex min-h-12 items-center break-all text-navy underline underline-offset-4">{c.email}</a> : 'Няма имейл. Ще трябва преди изпращане на доклада.'}</p>
          </Card>
        )}
        <section className="space-y-3" aria-labelledby="history">
          <h2 id="history" className="text-xl">Заявки ({c.requests.length})</h2>
          {c.requests.length === 0 && <p>Няма заявки.</p>}
          <ul className="space-y-3">
            {c.requests.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/requests/${r.id}`} className="block rounded-card border border-line bg-white p-4 hover:bg-warm">
                  <span className="flex flex-wrap items-center gap-3"><strong className="text-navy">{r.number}</strong><Badge>{STATUS_LABEL[r.status]}</Badge><span>{formatDate(r.createdAt)}</span></span>
                  <span className="mt-1 block">{[PROPERTY_LABEL[r.property.type], r.property.areaDm2 !== null && formatArea(r.property.areaDm2), r.property.address, r.property.district, r.property.city].filter(Boolean).join(', ')}</span>
                  <span className="block">{[r.package?.name ?? 'Без избран пакет', r.grossCents !== null ? `${formatEuro(r.grossCents)} с ДДС` : 'По запитване', CONTACT_ROLE_LABEL[r.contactRole as keyof typeof CONTACT_ROLE_LABEL]].filter(Boolean).join(', ')}</span>
                  {r.appointments[0] && <span className="block">Оглед: {formatDateTime(r.appointments[0].startsAt)}, {r.appointments[0].engineer.name}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        {!c.anonymizedAt && (
          <section className="space-y-4" aria-labelledby="privacy">
            <h2 id="privacy" className="text-xl">Лични данни</h2>
            <Card className="space-y-3">
              <h3>Копие на данните</h3>
              <p>Файл с всичко, което пазим за клиента. Без вътрешни суми и бележки.</p>
              <a href={`/admin/clients/${c.id}/export`} download className={buttonClass('secondary')}>Свали файл (JSON)</a>
            </Card>
            <Card className="space-y-3">
              <h3>Изтриване</h3>
              <p>Изтрива името, телефона, имейла, адресите, бележките, съобщенията, снимките и докладите. Линковете на клиента спират. Действието не може да се върне.</p>
              {open.length ? <Notice tone="warn">Има незавършени заявки: {open.map((r) => r.number).join(', ')}. Първо ги приключете или откажете.</Notice> : <EraseForm clientId={c.id} />}
            </Card>
          </section>
        )}
      </div>
    </StaffShell>
  )
}
