import Link from 'next/link'
import { Icon } from '@/components/icons'
import { Badge, cx, StatusBadge } from '@/components/ui'
import { PROPERTY_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { formatDateTime, formatTime, sofiaDay, sofiaToday } from '@/domain/time'
import { formatArea, formatEuro } from '@/domain/units'
import type { RequestRow } from '@/server/requests/list'

type Property = RequestRow['property']
export const propertyLine = (p: Property) => [p.type && PROPERTY_LABEL[p.type], p.areaDm2 !== null && formatArea(p.areaDm2)].filter(Boolean).join(', ')
export const placeLine = (p: Property) => [p.city, p.district, p.address].filter(Boolean).join(', ')
export const priceText = (cents: number | null) => (cents === null ? 'По запитване' : formatEuro(cents))
export const sourceLabel = (source: string | null) => (source === 'phone' ? 'По телефона' : source === 'partner' ? 'От партньор' : source === 'site' ? 'От сайта' : null)

/** Nothing for an erased client: the stored value is then only a placeholder. */
export const PhoneLink = ({ phone, className }: { phone: string; className?: string }) => phone.startsWith('+') && (
  <a href={`tel:${phone}`} className={cx('inline-flex min-h-12 items-center gap-2 whitespace-nowrap font-semibold text-navy underline underline-offset-4', className)}><Icon name="phone" className="size-4" />{formatPhone(phone)}</a>
)

/** What to do next with this request, or when. */
function when(r: RequestRow, now: Date) {
  const visit = r.appointments[0]
  const { start, end } = sofiaDay(sofiaToday(now))
  const at = (d: Date) => (d >= start && d < end ? `днес в ${formatTime(d)}` : formatDateTime(d))
  if (visit) return <>Оглед {at(visit.startsAt)}, {visit.engineer.name}</>
  if (r.callAt) return r.callAt <= now ? <span className="text-sev-red">Чака обаждане: {at(r.callAt)}</span> : <>Да звънна {at(r.callAt)}</>
  return r.callTime && <>Удобно за обаждане: {r.callTime}</>
}

export function RequestCard({ r, now, showStatus }: { r: RequestRow; now: Date; showStatus: boolean }) {
  const next = when(r, now)
  const place = [propertyLine(r.property), placeLine(r.property)].filter(Boolean).join('. ')
  return (
    <article className="flex h-full flex-col gap-2 rounded-card border border-line bg-white px-4 pb-1 pt-4 shadow-card transition-shadow duration-150 hover:shadow-lift">
      <Link href={`/admin/requests/${r.id}`} className="-my-2 flex min-h-12 items-center text-lg font-bold text-navy underline-offset-4 [overflow-wrap:anywhere] hover:underline">{r.client.name}</Link>
      <p className="text-sm">{[sourceLabel(r.source), formatDateTime(r.createdAt)].filter(Boolean).join(', ')}</p>
      <div className="flex flex-wrap gap-1.5 empty:hidden">
        {(showStatus || r.status === 'in_progress') && <StatusBadge status={r.status} />}
        {!showStatus && r.noAnswerCount > 0 && <Badge tone={r.needsDecision ? 'redSoft' : 'neutral'}>Не вдига: {r.noAnswerCount}</Badge>}
        {r.duplicateOfId && <Badge tone="neutral">Втора заявка</Badge>}
      </div>
      {next && <p className="flex items-start gap-2 font-semibold text-navy"><Icon name="clock" className="mt-0.5 size-5 text-sand-dark" /><span className="min-w-0">{next}</span></p>}
      {place && <p className="flex items-start gap-2"><Icon name="pin" className="mt-0.5 size-5 text-sand-dark" /><span className="min-w-0 [overflow-wrap:anywhere]">{place}</span></p>}
      {r.clientNote && <p className="line-clamp-2 [overflow-wrap:anywhere]">„{r.clientNote}“</p>}
      <div className="mt-auto border-t border-line pt-1"><PhoneLink phone={r.client.phone} /></div>
    </article>
  )
}
