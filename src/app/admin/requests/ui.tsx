import Link from 'next/link'
import { Badge, cx } from '@/components/ui'
import { PROPERTY_LABEL, STATUS_LABEL } from '@/domain/labels'
import { formatPhone } from '@/domain/phone'
import { formatDate, formatDateTime } from '@/domain/time'
import { formatArea, formatEuro } from '@/domain/units'
import type { Status } from '@/domain/workflow'
import type { RequestRow } from '@/server/requests/list'

const TONE: Record<Status, string> = {
  new: 'bg-navy text-white', calling: 'bg-sand-dark text-white', no_answer: 'bg-[#fdf6e3] text-navy ring-1 ring-sev-yellow',
  scheduled: 'bg-[#e4ebf3] text-navy', in_progress: 'bg-[#e4ebf3] text-navy', submitted: 'bg-[#e4ebf3] text-navy', in_review: 'bg-[#e4ebf3] text-navy',
  returned: 'bg-[#fdf6e3] text-navy ring-1 ring-sev-yellow', approved: 'bg-[#edf5f0] text-navy', sent: 'bg-[#edf5f0] text-navy', closed: 'bg-warm-2 text-ink', cancelled: 'bg-warm-2 text-ink',
}
export const StatusBadge = ({ status }: { status: Status }) => <span className={cx('inline-block whitespace-nowrap rounded px-2.5 py-0.5 text-sm font-semibold', TONE[status])}>{STATUS_LABEL[status]}</span>

export function Flags({ r }: { r: Pick<RequestRow, 'needsDecision' | 'duplicateOfId' | 'outOfRegion' | 'noAnswerCount' | 'asap'> }) {
  const list = [
    r.needsDecision && 'За решение', r.duplicateOfId && 'Възможен дубликат', r.outOfRegion && 'Извън района', r.asap && 'Спешно',
    r.noAnswerCount > 0 && `Без отговор: ${r.noAnswerCount}`,
  ].filter(Boolean)
  return list.length ? <span className="flex flex-wrap gap-1.5">{list.map((t) => <Badge key={String(t)}>{t}</Badge>)}</span> : null
}

export const propertyLine = (p: RequestRow['property']) =>
  [PROPERTY_LABEL[p.type], p.areaDm2 !== null && formatArea(p.areaDm2)].filter(Boolean).join(', ')
export const placeLine = (p: RequestRow['property']) => [p.city, p.district, p.address].filter(Boolean).join(', ')
export const priceText = (cents: number | null) => (cents === null ? 'По запитване' : formatEuro(cents))

/** Nothing for an erased client: the stored value is then only a placeholder. */
export const PhoneLink = ({ phone, className }: { phone: string; className?: string }) => phone.startsWith('+') && (
  <a href={`tel:${phone}`} className={cx('inline-flex min-h-12 items-center whitespace-nowrap font-semibold text-navy underline underline-offset-4', className)}>{formatPhone(phone)}</a>
)

/** One request as a compact block: board columns, phones and the Today screen. */
export function RequestCard({ r, extra, hideStatus }: { r: RequestRow; extra?: React.ReactNode; hideStatus?: boolean }) {
  return (
    <article className="rounded-card border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <Link href={`/admin/requests/${r.id}`} className="-my-2 inline-flex min-h-12 min-w-0 py-2 items-center text-lg font-bold text-navy underline-offset-4 [overflow-wrap:anywhere] hover:underline">{r.client.name}</Link>
        {!hideStatus && <StatusBadge status={r.status} />}
      </div>
      {extra && <div className="font-semibold text-navy">{extra}</div>}
      <p className="text-sm">{r.number}, {formatDateTime(r.createdAt)}</p>
      <p className="text-sm [overflow-wrap:anywhere]">{propertyLine(r.property)}. {placeLine(r.property)}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <PhoneLink phone={r.client.phone} />
        {r.signingDeadline && <span className="text-sm">Подписване: {formatDate(r.signingDeadline)}</span>}
      </div>
      <Flags r={r} />
    </article>
  )
}
