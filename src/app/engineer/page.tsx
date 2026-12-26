import type { Metadata } from 'next'
import { Icon } from '@/components/icons'
import { StaffShell } from '@/components/staff-shell'
import { buttonClass, Card, Empty, Notice, PageHead, StatusBadge } from '@/components/ui'
import { formatPhone } from '@/domain/phone'
import { formatDate, formatTime, sofiaDay, sofiaToday, toSofia } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { myVisits, type OpenVisit } from '@/server/inspections/visits'
import { OpenButton } from './open-button'

export const metadata: Metadata = { title: 'Моите огледи' }

const place = (p: { city: string; district: string | null; address: string | null }) => [p.city, p.district, p.address].filter(Boolean).join(', ')

export default async function Page() {
  const user = await requirePage('engineer')
  const { open, done } = await myVisits(user.id)
  const { start, end } = sofiaDay(sofiaToday())
  const returned = open.filter((v) => v.request.status === 'returned')
  const rest = open.filter((v) => v.request.status !== 'returned')
  const groups: [string, OpenVisit[]][] = [
    ['Върнати за поправка', returned],
    ['Незавършени', rest.filter((v) => v.startsAt < start)],
    ['Днес', rest.filter((v) => v.startsAt >= start && v.startsAt < end)],
    ['Предстоят', rest.filter((v) => v.startsAt >= end)],
  ]
  return (
    <StaffShell user={user}>
      <div className="space-y-8">
        <PageHead title="Моите огледи" sub={toSofia(new Date()).toFormat('cccc, d LLLL yyyy')} />
        {groups.map(([title, visits]) => (visits.length > 0 || title === 'Днес') && (
          <section key={title} className="space-y-3">
            <h2 className="text-xl">{title}</h2>
            {visits.length ? <div className="grid gap-4 md:grid-cols-2">{visits.map((v) => <Visit key={v.request.id} v={v} userId={user.id} />)}</div> : <Empty icon="calendar">Няма огледи за днес.</Empty>}
          </section>
        ))}
        {done.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl">Предадени</h2>
            <ul className="divide-y divide-line rounded-card border border-line bg-white shadow-card">
              {done.map((i) => (
                <li key={i.id}>
                  <a href={`/engineer/inspections/${i.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 hover:bg-warm">
                    <span className="min-w-0"><span className="block font-semibold text-navy">{place(i.request.property)}</span><span className="text-sm">{i.request.number}{i.submittedAt && `, предаден на ${formatDate(i.submittedAt)}`}</span></span>
                    <StatusBadge status={i.request.status} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </StaffShell>
  )
}

function Visit({ v, userId }: { v: OpenVisit; userId: string }) {
  const { request: r } = v
  const p = r.property
  const address = place(p)
  const details = [
    p.floor !== null && `етаж ${p.floor}`, p.entranceBell && `вход и звънец: ${p.entranceBell}`, p.accessPerson && `отваря: ${p.accessPerson}`, p.parkingNote && `паркиране: ${p.parkingNote}`,
  ].filter(Boolean).join('; ')
  const inspection = r.inspection?.engineerId === userId ? r.inspection : null
  return (
    <Card className="flex flex-col gap-3 !p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-bold text-navy"><span className="text-2xl">{formatTime(v.startsAt)}</span> <span className="whitespace-nowrap font-semibold">{toSofia(v.startsAt).toFormat('ccc, dd.MM')}</span></p>
        {r.status !== 'scheduled' && <StatusBadge status={r.status} />}
      </div>
      <div>
        <p className="text-lg font-semibold leading-snug text-navy">{address}</p>
        {details && <p className="text-sm">{details[0]!.toUpperCase() + details.slice(1)}</p>}
        <p className="text-sm">{r.number}{r.package && `, пакет ${r.package.name}`}</p>
      </div>
      {r.status === 'returned' && inspection?.returnNote && <Notice tone="warn"><span className="whitespace-pre-wrap">{inspection.returnNote}</span></Notice>}
      <div className="mt-auto grid grid-cols-2 gap-2">
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer" className={buttonClass('secondary', '!px-2')}><Icon name="pin" />Навигация</a>
        <a href={`tel:${r.client.phone}`} aria-label={`Обадете се на ${r.client.name}, ${formatPhone(r.client.phone)}`} className={buttonClass('secondary', '!px-2')}><Icon name="phone" /><span className="truncate">{r.client.name}</span></a>
      </div>
      {inspection
        ? <a href={`/engineer/inspections/${inspection.id}`} className={buttonClass('primary')}>{r.status === 'scheduled' ? 'Отвори огледа' : 'Продължи огледа'}</a>
        : <OpenButton requestId={r.id} />}
    </Card>
  )
}
