import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SchedulePicker } from '@/components/schedule-picker'
import { StaffShell } from '@/components/staff-shell'
import { Icon } from '@/components/icons'
import { BackLink, ButtonLink, buttonClass, Card, Notice, StatusBadge } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { BEFORE_APPROVAL, BEFORE_VISIT, parseSlots, slotLabel, TO_CALL } from '@/domain/requests'
import { formatDate, formatDateTime, sofiaToday, toSofia } from '@/domain/time'
import { formatScaled } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { loadRequest, type RequestDetail } from '@/server/requests/detail'
import { priceText, sourceLabel } from '../ui'
import { CallPanel } from './call-panel'
import { DetailsForm, MoneyForm, TeamNote } from './details-form'
import { ApplyPrice, CloseRequest, CopyButton, ManualPrice, ReasonForm } from './small-actions'

export const metadata: Metadata = { title: 'Заявка' }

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
  const toCall = TO_CALL.includes(r.status)
  const beforeVisit = BEFORE_VISIT.includes(r.status)
  return (
    <StaffShell user={user} wide>
      <BackLink href="/admin/requests">Към заявките</BackLink>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusBadge status={r.status} />
              <span>{[r.number, sourceLabel(r.source), formatDateTime(r.createdAt)].filter(Boolean).join(', ')}</span>
            </div>
            <h1 className="text-3xl [overflow-wrap:anywhere]">{r.client.name}</h1>
            {!r.erased && <div className="flex flex-wrap items-center gap-3">
              <a href={`tel:${r.client.phone}`} className={buttonClass('primary', 'min-h-14 w-full text-2xl whitespace-nowrap sm:w-auto sm:px-7')}><Icon name="phone" className="size-6" />{formatPhone(r.client.phone)}</a>
              <CopyButton text={r.client.phone} />
            </div>}
            <FromClient r={r} />
          </Card>

          {r.erased && <Notice>Личните данни по тази заявка са изтрити и тя не се променя.</Notice>}
          {r.status === 'cancelled' && <Notice tone="warn"><strong>Заявката е отказана.</strong> {r.cancelReason}</Notice>}
          {r.duplicateOf && <Notice tone="warn">Същият човек има и по-ранна заявка от последното денонощие: <Link className="font-semibold underline" href={`/admin/requests/${r.duplicateOf.id}`}>{r.duplicateOf.number}</Link>.</Notice>}
          {r.outOfRegion && <Notice tone="warn">Имотът е извън района, в който работим. Уточнете дали и на каква цена поемаме огледа.</Notice>}

          {toCall && !r.erased && <CallPanel requestId={r.id} noAnswerCount={r.noAnswerCount} needsDecision={r.needsDecision} />}
          <Card className="space-y-5">
            <h2 className="text-xl">Имотът</h2>
            <DetailsForm
              requestId={r.id} packages={r.packages} packageLocked={!beforeVisit} locked={r.erased || r.status === 'cancelled'}
              values={{
                type: p.type, city: p.city, district: p.district ?? '', address: p.address ?? '', area: p.areaDm2 === null ? '' : formatScaled(p.areaDm2, 2), floor: p.floor === null ? '' : String(p.floor),
                entranceBell: p.entranceBell ?? '', accessPerson: p.accessPerson ?? '', parkingNote: p.parkingNote ?? '', hasGas: p.hasGas, hasTerrace: p.hasTerrace, terraceEnclosed: p.terraceEnclosed,
                basementAccess: p.basementAccess, roofAccess: p.roofAccess, hasPlan: p.hasPlan, packageId: r.packageId, email: r.client.email ?? '',
                accessBy: r.accessBy === 'client' || r.accessBy === 'broker' || r.accessBy === 'owner' ? r.accessBy : null,
              }}
            >
              <PriceBox r={r} />
            </DetailsForm>
          </Card>
          <Card className="space-y-4">
            <h2 id="chas" className="scroll-mt-6 text-xl">Час за оглед</h2>
            {visit && !beforeVisit && <p className="text-lg font-semibold text-navy">{formatDateTime(visit.startsAt)}, {visit.engineer.name}</p>}
            {wrongLength && <Notice tone="warn">Запазеното време не отговаря на избрания пакет ({r.package!.durationMin} мин). Преместете часа, за да се запази вярната продължителност.</Notice>}
            {!beforeVisit ? !visit && <p>Няма запазен час.</p>
              : p.type && p.city ? <SchedulePicker requestId={r.id} />
              : <Notice>Първо попълнете населеното място и вида на имота. После тук избирате ден и час.</Notice>}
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
          <Card><TeamNote requestId={r.id} note={r.internalNote ?? ''} locked={r.erased} /></Card>
          {r.earlier.length > 0 && (
            <Card className="space-y-2">
              <h2 className="text-xl">Други заявки на клиента</h2>
              <ul>{r.earlier.map((e) => <li key={e.id}><Link className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4" href={`/admin/requests/${e.id}`}>{e.number}</Link>, {STATUS_LABEL[e.status]}</li>)}</ul>
            </Card>
          )}
          <Card className="space-y-1 !py-3">
            <More title="История">
              <ol className="ml-1.5 space-y-4 border-l-2 border-line pl-5">
                {r.history.map((h) => (
                  <li key={h.key} className="relative [overflow-wrap:anywhere] before:absolute before:-left-[1.7rem] before:top-1.5 before:size-3 before:rounded-full before:border-2 before:border-white before:bg-sand">
                    <p className="font-semibold text-navy">{h.title}</p>
                    {h.note && <p>{h.note}</p>}
                    <p className="text-sm">{formatDateTime(h.at)}{h.who && `, ${h.who}`}</p>
                  </li>
                ))}
              </ol>
            </More>
            <More title="Вътрешни пари">
              <MoneyForm
                requestId={r.id} locked={r.erased} partner={r.partner && `${r.partner.name}${r.partner.discountCents === null ? '' : `, обичайна отстъпка ${priceText(r.partner.discountCents)}`}`}
                values={{ engineerFee: euro(r.engineerFeeCents), partnerDiscount: euro(r.partnerDiscountCents) }}
              />
            </More>
            {beforeApproval && !toCall && <ReasonForm requestId={r.id} kind="cancel" />}
          </Card>
          {r.status === 'sent' && <Card><CloseRequest requestId={r.id} /></Card>}
        </div>
      </div>
    </StaffShell>
  )
}

const More = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <details><summary className="flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">{title}</summary><div className="pb-3 pt-2">{children}</div></details>
)

/** What the client told us. Only what is known; requests from before D53 carry more. */
function FromClient({ r }: { r: RequestDetail }) {
  const slots = parseSlots(r.preferredSlots)
  const deadline = r.signingDeadline
  const left = deadline && daysTo(deadline)
  const listing = safeUrl(r.property.listingUrl)
  const rows = ([
    [r.callAt && 'Уговорено обаждане', r.callAt && formatDateTime(r.callAt)],
    [r.callTime && 'Удобно за обаждане', r.callTime],
    [(slots.length > 0 || r.asap) && 'Удобно за оглед', <>{r.asap && <span className="block">Възможно най-скоро</span>}{slots.map((s) => <span key={s.date + s.part} className="block">{toSofia(new Date(`${s.date}T12:00:00Z`)).toFormat('ccc')} {slotLabel(s)}</span>)}</>],
    [deadline && 'Подписване', deadline && <>{formatDate(deadline)}{left !== null && left >= 0 && left <= 7 && <span className="text-sev-red">{left === 0 ? ', днес' : left === 1 ? ', утре' : `, след ${left} дни`}</span>}</>],
    [r.partner && 'Партньор', r.partner?.name],
  ] as [string | false | null, React.ReactNode][]).filter(([k]) => k)
  return (
    <>
      {r.clientNote && <p className="whitespace-pre-line border-l-4 border-sand pl-4 text-lg text-navy [overflow-wrap:anywhere]">{r.clientNote}</p>}
      {rows.length > 0 && <dl className="flex flex-wrap gap-x-10 gap-y-3">{rows.map(([k, v]) => <div key={String(k)}><dt className="text-sm">{k}</dt><dd className="font-semibold text-navy">{v}</dd></div>)}</dl>}
      {listing && <a href={listing} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">Обявата на имота</a>}
    </>
  )
}

const MISSING = { package: 'Изберете пакет, за да се изчисли.', type: 'Изберете вид имот, за да се изчисли.', area: 'Попълнете площта, за да се изчисли.' } as const
/** The frozen price, and a new one only when the details have changed since. */
function PriceBox({ r }: { r: RequestDetail }) {
  const { agreed, current, missing, manual, canApply, canSetManual } = r.price
  return (
    <div className="rounded-lg bg-warm px-4 py-3">
      <p className="text-sm">Цена с ДДС</p>
        <p className="text-3xl font-bold text-navy">{priceText(agreed?.grossCents ?? null)}</p>
        {missing && !agreed && <p className="text-sm">{MISSING[missing]}</p>}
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
  )
}
