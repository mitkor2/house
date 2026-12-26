import Link from 'next/link'
import { Icon } from '@/components/icons'
import { Badge, cx, StatusBadge } from '@/components/ui'
import { PROPERTY_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { formatDate, formatDateTime } from '@/domain/time'
import { formatArea, formatEuro } from '@/domain/units'
import type { RequestRow } from '@/server/requests/list'

export function Flags({ r }: { r: Pick<RequestRow, 'needsDecision' | 'duplicateOfId' | 'outOfRegion' | 'noAnswerCount' | 'asap'> }) {
  const list: [string | false, 'red' | 'redSoft' | 'yellow' | 'neutral'][] = [
    [r.needsDecision && 'За решение', 'redSoft'], [r.asap && 'Спешно', 'yellow'], [!!r.duplicateOfId && 'Възможен дубликат', 'neutral'], [r.outOfRegion && 'Извън района', 'neutral'],
    [r.noAnswerCount > 0 && `Без отговор: ${r.noAnswerCount}`, 'neutral'],
  ]
  const shown = list.filter(([t]) => t)
  return shown.length ? <span className="flex flex-wrap gap-1.5">{shown.map(([t, tone]) => <Badge key={String(t)} tone={tone}>{t}</Badge>)}</span> : null
}

export const propertyLine = (p: RequestRow['property']) =>
  [PROPERTY_LABEL[p.type], p.areaDm2 !== null && formatArea(p.areaDm2)].filter(Boolean).join(', ')
export const placeLine = (p: RequestRow['property']) => [p.city, p.district, p.address].filter(Boolean).join(', ')
export const priceText = (cents: number | null) => (cents === null ? 'По запитване' : formatEuro(cents))

/** Nothing for an erased client: the stored value is then only a placeholder. */
export const PhoneLink = ({ phone, className }: { phone: string; className?: string }) => phone.startsWith('+') && (
  <a href={`tel:${phone}`} className={cx('inline-flex min-h-12 items-center gap-2 whitespace-nowrap font-semibold text-navy underline underline-offset-4', className)}><Icon name="phone" className="size-4" />{formatPhone(phone)}</a>
)

/** One request as a compact block: board columns, phones and the Today screen. */
export function RequestCard({ r, extra, hideStatus }: { r: RequestRow; extra?: React.ReactNode; hideStatus?: boolean }) {
  return (
    <article className="space-y-2 rounded-card border border-line bg-white px-4 pb-1 pt-4 shadow-card transition-shadow duration-150 hover:shadow-lift">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link href={`/admin/requests/${r.id}`} className="-my-2 inline-flex min-h-12 min-w-0 items-center py-2 text-lg font-bold text-navy underline-offset-4 [overflow-wrap:anywhere] hover:underline">{r.client.name}</Link>
        {!hideStatus && <StatusBadge status={r.status} />}
      </div>
      <p className="!mt-0 text-sm">{r.number}, {formatDateTime(r.createdAt)}</p>
      {extra && <div className="flex items-start gap-2 font-semibold text-navy"><Icon name="clock" className="mt-0.5 size-5 text-sand-dark" /><span className="min-w-0">{extra}</span></div>}
      <p className="flex items-start gap-2"><Icon name="pin" className="mt-0.5 size-5 text-sand-dark" /><span className="min-w-0 [overflow-wrap:anywhere]">{propertyLine(r.property)}. {placeLine(r.property)}</span></p>
      <Flags r={r} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-1">
        <PhoneLink phone={r.client.phone} />
        {r.signingDeadline && <strong className="text-sm text-navy">Подписване: {formatDate(r.signingDeadline)}</strong>}
      </div>
    </article>
  )
}
