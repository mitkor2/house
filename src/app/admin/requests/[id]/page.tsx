import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SchedulePicker } from '@/components/schedule-picker'
import { StaffShell } from '@/components/staff-shell'
import { Icon } from '@/components/icons'
import { BackLink, ButtonLink, buttonClass, Card, Notice, StatusBadge } from '@/components/ui'
import { ACCESS_LABEL, CONSTRUCTION_LABEL, CONTACT_ROLE_LABEL, PROPERTY_LABEL, STAGE_LABEL, STATUS_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { BEFORE_APPROVAL, BEFORE_VISIT, parseSlots, slotLabel } from '@/domain/requests'
import { formatDate, formatDateTime, sofiaToday, toSofia } from '@/domain/time'
import { formatArea, formatScaled } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { loadRequest, type RequestDetail } from '@/server/requests/detail'
import { priceText } from '../ui'
import { CallPanel } from './call-panel'
import { DetailsForm, InternalForm } from './details-form'
import { ApplyPrice, CloseRequest, CopyButton, ManualPrice, ReasonForm } from './small-actions'

export const metadata: Metadata = { title: 'Заявка' }

const label = (map: Record<string, string>, key: string | null) => (key ? map[key] ?? key : null)
const euro = (cents: number | null) => (cents === null ? '' : formatScaled(cents, 2))
/** Only web links typed by the client become links. */
const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null)

function daysTo(d: Date) {
  // A calendar date is stored at UTC midnight.
  return Math.round((d.getTime() - Date.parse(sofiaToday())) / 86_400_000)
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage('admin')
  const r = await loadRequest((await params).id)
  if (!r) notFound()
  const p = r.property
  const beforeApproval = BEFORE_APPROVAL.includes(r.status) && !r.inspection?.report?._count.versions
  const visit = r.appointments.find((a) => a.status === 'active')
  const wrongLength = visit && r.package && r.status === 'scheduled' && (visit.endsAt.getTime() - visit.startsAt.getTime()) / 60_000 !== r.package.durationMin
  return (
    <StaffShell user={user} wide>
      <BackLink href="/admin/requests">Към всички заявки</BackLink>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusBadge status={r.status} />
              <span>{r.number}, подадена {formatDateTime(r.createdAt)}</span>
            </div>
            <h1 className="text-3xl [overflow-wrap:anywhere]">{r.client.name}</h1>
            {!r.erased && <div className="flex flex-wrap items-center gap-3">
              <a href={`tel:${r.client.phone}`} className={buttonClass('primary', 'min-h-14 w-full text-2xl whitespace-nowrap sm:w-auto sm:px-7')}><Icon name="phone" className="size-6" />{formatPhone(r.client.phone)}</a>
              <CopyButton text={r.client.phone} />
            </div>}
            <CallHint r={r} />
          </Card>

          {r.erased && <Notice>Личните данни по тази заявка са изтрити и тя не се променя.</Notice>}
          {r.status === 'cancelled' && <Notice tone="warn"><strong>Заявката е отказана.</strong> {r.cancelReason}</Notice>}
          {r.duplicateOf && <Notice tone="warn">Възможен дубликат на <Link className="font-semibold underline" href={`/admin/requests/${r.duplicateOf.id}`}>{r.duplicateOf.number}</Link>.</Notice>}
          {r.duplicates.length > 0 && <Notice tone="warn">Има възможен дубликат: {r.duplicates.map((d) => <Link key={d.id} className="mr-2 font-semibold underline" href={`/admin/requests/${d.id}`}>{d.number}</Link>)}</Notice>}
          {r.outOfRegion && <Notice tone="warn">Имотът е извън района, в който работим. Уточнете дали и на каква цена поемаме огледа.</Notice>}

          {beforeApproval && <CallPanel requestId={r.id} noAnswerCount={r.noAnswerCount} needsDecision={r.needsDecision} />}
          <Facts r={r} />
          <DetailsForm
            requestId={r.id} packages={r.packages} packageLocked={!BEFORE_VISIT.includes(r.status)} locked={r.erased || r.status === 'cancelled'}
            values={{
              type: p.type, city: p.city, district: p.district ?? '', address: p.address ?? '', area: p.areaDm2 === null ? '' : formatScaled(p.areaDm2, 2), floor: p.floor === null ? '' : String(p.floor),
              entranceBell: p.entranceBell ?? '', accessPerson: p.accessPerson ?? '', parkingNote: p.parkingNote ?? '', hasGas: p.hasGas, hasTerrace: p.hasTerrace, terraceEnclosed: p.terraceEnclosed,
              basementAccess: p.basementAccess, roofAccess: p.roofAccess, hasPlan: p.hasPlan, packageId: r.packageId, email: r.client.email ?? '',
              accessBy: r.accessBy === 'client' || r.accessBy === 'broker' || r.accessBy === 'owner' ? r.accessBy : null,
            }}
          />
          <Card className="space-y-4">
            <h2 className="text-xl">Инженер и час</h2>
            {visit && r.status !== 'calling' && r.status !== 'scheduled' && <p className="text-lg font-semibold text-navy">{formatDateTime(visit.startsAt)}, {visit.engineer.name}</p>}
            {wrongLength && <Notice tone="warn">Запазеното време не отговаря на избрания пакет ({r.package!.durationMin} мин). Преместете часа, за да се запази вярната продължителност.</Notice>}
            {r.status === 'calling' || r.status === 'scheduled'
              ? <SchedulePicker requestId={r.id} />
              : BEFORE_VISIT.includes(r.status) ? <p>Часът се избира след разговор. Отбележете „Говорихме“ и календарът се отваря.</p>
              : !visit && <p>Няма запазен час.</p>}
            {r.status === 'scheduled' && <ReasonForm requestId={r.id} kind="return" />}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          {r.inspection && (
            <Card className="space-y-3">
              <h2 className="text-xl">Оглед и доклад</h2>
              <div className="flex flex-wrap gap-3">
                {r.status !== 'scheduled' && r.status !== 'in_progress' && <ButtonLink variant="secondary" href={`/review/${r.inspection.id}`}>Към огледа</ButtonLink>}
                <ButtonLink variant="secondary" href={`/admin/reports/${r.inspection.id}`}>Към доклада</ButtonLink>
              </div>
            </Card>
          )}
          <InternalForm
            requestId={r.id} locked={r.erased} partner={r.partner && `${r.partner.name}${r.partner.discountCents === null ? '' : `, обичайна отстъпка ${priceText(r.partner.discountCents)}`}`}
            values={{ internalNote: r.internalNote ?? '', engineerFee: euro(r.engineerFeeCents), partnerDiscount: euro(r.partnerDiscountCents) }}
          />
          {r.earlier.length > 0 && (
            <Card className="space-y-2">
              <h2 className="text-xl">Други заявки на клиента</h2>
              <ul>{r.earlier.map((e) => <li key={e.id}><Link className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4" href={`/admin/requests/${e.id}`}>{e.number}</Link>, {STATUS_LABEL[e.status]}</li>)}</ul>
            </Card>
          )}
          <Card className="space-y-4">
            <h2 className="text-xl">История</h2>
            <ol className="ml-1.5 space-y-4 border-l-2 border-line pl-5">
              {r.history.map((h) => (
                <li key={h.key} className="relative [overflow-wrap:anywhere] before:absolute before:-left-[1.7rem] before:top-1.5 before:size-3 before:rounded-full before:border-2 before:border-white before:bg-sand">
                  <p className="font-semibold text-navy">{h.title}</p>
                  {h.note && <p>{h.note}</p>}
                  <p className="text-sm">{formatDateTime(h.at)}{h.who && `, ${h.who}`}</p>
                </li>
              ))}
            </ol>
          </Card>
          {beforeApproval && <Card><ReasonForm requestId={r.id} kind="cancel" /></Card>}
          {r.status === 'sent' && <Card><CloseRequest requestId={r.id} /></Card>}
        </div>
      </div>
    </StaffShell>
  )
}

function CallHint({ r }: { r: RequestDetail }) {
  if (r.callAt) return <p className="text-lg font-semibold text-navy">Уговорено обаждане: {formatDateTime(r.callAt)}</p>
  return r.callTime ? <p className="text-lg">Удобно време за обаждане: <strong className="text-navy">{r.callTime}</strong></p> : null
}

/** What the client told us, and the frozen price. */
function Facts({ r }: { r: RequestDetail }) {
  const p = r.property
  const slots = parseSlots(r.preferredSlots)
  const deadline = r.signingDeadline
  const left = deadline && daysTo(deadline)
  const { agreed, current, missing, manual, canApply, canSetManual } = r.price
  const listing = safeUrl(p.listingUrl)
  const rows: [string, React.ReactNode][] = [
    ['Удобни интервали', slots.length || r.asap ? <>{r.asap && <strong className="block text-navy">Възможно най-скоро</strong>}{slots.map((s) => <span key={s.date + s.part} className="block">{toSofia(new Date(`${s.date}T12:00:00Z`)).toFormat('ccc')} {slotLabel(s)}</span>)}</> : 'Не са посочени'],
    ['Подписване', deadline ? <>{formatDate(deadline)}{left !== null && left >= 0 && left <= 7 && <strong className="block text-sev-red">{left === 0 ? 'Днес' : left === 1 ? 'Утре' : `След ${left} дни`}</strong>}</> : 'Няма посочен срок'],
    ['Имот', [PROPERTY_LABEL[p.type], p.areaDm2 !== null && formatArea(p.areaDm2), p.roomsCount !== null && `${p.roomsCount} стаи`, label(STAGE_LABEL, p.stage), label(CONSTRUCTION_LABEL, p.construction)].filter(Boolean).join(', ')],
    ['Достъп', [label(ACCESS_LABEL, r.accessBy), p.accessPerson].filter(Boolean).join(', ') || 'Не е посочен'],
    ['Подава', [label(CONTACT_ROLE_LABEL, r.contactRole), r.partner && `партньор ${r.partner.name}`].filter(Boolean).join(', ')],
    ['Пакет', r.package?.name ?? 'Иска съвет'],
  ]
  return (
    <Card className="space-y-5">
      <h2 className="text-xl">От заявката</h2>
      <div>
        <p className="text-sm">Цена с ДДС</p>
        <p className="text-3xl font-bold text-navy">{priceText(agreed?.grossCents ?? null)}</p>
        {missing && !agreed && <p className="text-sm">{missing === 'package' ? 'Изберете пакет, за да се изчисли.' : 'Попълнете площта, за да се изчисли.'}</p>}
        {manual && <p className="text-sm">Договорена по телефона.</p>}
        {canApply && agreed && !current ? (
          <div className="mt-3 space-y-3 rounded-lg border border-sev-yellow bg-yellow-soft px-4 py-3 text-navy">
            <p>Пакетът или имотът е променен и за него няма обявена цена. Запишете договорената цена или върнете „По запитване“.</p>
            <ApplyPrice requestId={r.id} grossCents={null} label="Приложи „По запитване“" />
          </div>
        ) : canApply && (
          <div className="mt-3 space-y-3 rounded-lg border border-sev-yellow bg-yellow-soft px-4 py-3 text-navy">
            <p>По сегашните данни и цени: <strong>{current ? priceText(current.grossCents) : 'по запитване'}</strong>. Цената в заявката не е променена.</p>
            <ApplyPrice requestId={r.id} grossCents={current?.grossCents ?? null} label={current ? `Приложи ${priceText(current.grossCents)}` : 'Приложи „По запитване“'} />
          </div>
        )}
        {canSetManual && <ManualPrice key={`${agreed?.grossCents}-${manual}`} requestId={r.id} agreedCents={agreed?.grossCents ?? null} initial={manual ? formatScaled(agreed!.grossCents, 2, agreed!.grossCents % 100 ? 2 : 0) : ''} />}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 lg:grid-cols-3">
        {rows.map(([k, v]) => <div key={k} className={k === 'Имот' ? 'max-lg:col-span-2' : undefined}><dt className="text-sm">{k}</dt><dd className="font-semibold text-navy [overflow-wrap:anywhere]">{v}</dd></div>)}
      </dl>
      {r.clientNote && <div><p className="text-sm">Бележка от клиента</p><p className="whitespace-pre-line text-navy [overflow-wrap:anywhere]">{r.clientNote}</p></div>}
      {listing && <a href={listing} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Обявата на имота</a>}
    </Card>
  )
}
