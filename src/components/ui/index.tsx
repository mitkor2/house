import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { SEVERITY_LABEL, STATUS_LABEL } from '@/domain/labels'
import type { Status } from '@/domain/workflow'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

const VARIANT = {
  primary: 'bg-navy text-white shadow-card hover:bg-navy-soft active:bg-navy',
  secondary: 'border border-control text-navy bg-white hover:border-navy hover:bg-warm active:bg-warm-2',
  quiet: 'text-navy underline underline-offset-4 hover:decoration-2',
  danger: 'bg-sev-red text-white hover:brightness-90',
} as const
export const buttonClass = (variant: keyof typeof VARIANT = 'primary', className?: string) =>
  cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-5 py-2.5 align-middle text-center font-semibold transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none', VARIANT[variant], className)

export function Button({ variant, className, type = 'button', ...p }: ComponentProps<'button'> & { variant?: keyof typeof VARIANT }) {
  return <button type={type} className={buttonClass(variant, className)} {...p} />
}
export function ButtonLink({ variant, className, ...p }: ComponentProps<typeof Link> & { variant?: keyof typeof VARIANT }) {
  return <Link className={buttonClass(variant, className)} {...p} />
}
export const inputClass = 'block min-h-12 w-full rounded-lg border border-control bg-white px-3.5 py-2 text-base text-navy transition-colors duration-150 hover:border-navy disabled:bg-warm-2 placeholder:text-[#6b7683] aria-invalid:border-sev-red aria-invalid:border-2'

/** Label, hint and error wired together. The control must use id={id} and aria-describedby={`${id}-d`}. */
export function Field({ id, label, hint, error, optional, children }: { id: string; label: string; hint?: string; error?: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-semibold text-navy">
        {label}{optional && <span className="font-normal text-ink"> (по желание)</span>}
      </label>
      {children}
      <div id={`${id}-d`}>
        {hint && <p className="text-sm">{hint}</p>}
        {error && <p role="alert" className="flex items-start gap-1.5 text-sm font-semibold text-sev-red"><Icon name="alert" className="mt-0.5 size-4" />{error}</p>}
      </div>
    </div>
  )
}
export function Card({ className, ...p }: ComponentProps<'div'>) {
  return <div className={cx('rounded-card border border-line bg-white p-4 shadow-card sm:p-6', className)} {...p} />
}
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  const t = { info: 'border-line bg-warm', warn: 'border-sev-yellow bg-yellow-soft', error: 'border-sev-red bg-red-soft', ok: 'border-sev-green bg-green-soft' }[tone]
  const [icon, color] = ({ info: ['info', 'text-sand-dark'], warn: ['alert', 'text-[#7a5a0c]'], error: ['alert', 'text-sev-red'], ok: ['check', 'text-sev-green'] } as const)[tone]
  return <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-lg border px-4 py-3 text-navy', t)}><Icon name={icon} className={cx('mt-0.5 size-5', color)} /><div className="min-w-0 flex-1">{children}</div></div>
}
/** Severity always carries the word, never colour alone. */
export function SeverityBadge({ severity }: { severity: keyof typeof SEVERITY_LABEL }) {
  const t = { red: 'bg-sev-red text-white', yellow: 'bg-sev-yellow text-navy', green: 'bg-sev-green text-white', info: 'bg-warm-2 text-navy' }[severity]
  return <span className={cx('inline-block shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold', t)}>{SEVERITY_LABEL[severity]}</span>
}
const BADGE = { neutral: 'bg-warm-2 text-navy', red: 'bg-sev-red text-white', redSoft: 'bg-red-soft text-sev-red', yellow: 'bg-yellow-soft text-[#6b4e08]' } as const
export function Badge({ children, className, tone = 'neutral' }: { children: ReactNode; className?: string; tone?: keyof typeof BADGE }) {
  return <span className={cx('inline-block shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold', BADGE[tone], className)}>{children}</span>
}
const STATUS_TONE: Record<Status, string> = {
  new: 'bg-navy text-white', calling: 'bg-sand-dark text-white', no_answer: 'bg-yellow-soft text-[#6b4e08]', returned: 'bg-yellow-soft text-[#6b4e08]',
  scheduled: 'bg-blue-soft text-navy-soft', in_progress: 'bg-blue-soft text-navy-soft', submitted: 'bg-blue-soft text-navy-soft', in_review: 'bg-blue-soft text-navy-soft',
  approved: 'bg-green-soft text-[#23573b]', sent: 'bg-green-soft text-[#23573b]', closed: 'bg-warm-2 text-ink', cancelled: 'bg-warm-2 text-ink',
}
export const StatusBadge = ({ status }: { status: Status }) => <span className={cx('inline-block shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold', STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>

/** Title row of a staff screen, with what belongs to the whole screen on the right. */
export function PageHead({ title, sub, badge, children }: { title: ReactNode; sub?: ReactNode; badge?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className="text-2xl [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>{badge}</div>
        {sub && <p className="mt-1 first-letter:uppercase">{sub}</p>}
      </div>
      {children}
    </div>
  )
}
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="-ml-1 inline-flex min-h-12 items-center gap-1 font-semibold text-navy underline-offset-4 hover:underline"><Icon name="back" className="size-4" />{children}</Link>
}
/** Two or more views of the same thing. */
export function Segmented({ label, items, current = 'page', className }: { label: string; items: { href: string; label: ReactNode; on: boolean }[]; current?: 'page' | 'true'; className?: string }) {
  return (
    <nav aria-label={label} className={cx('inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-[#e8e6e1] p-1', className)}>
      {items.map((i) => <Link key={i.href} href={i.href} aria-current={i.on ? current : undefined} className={cx('inline-flex min-h-12 items-center rounded-lg px-4 font-semibold text-navy transition-colors duration-150 max-sm:px-2.5 max-sm:text-[15px]', i.on ? 'bg-white shadow-card' : 'hover:bg-white/60')}>{i.label}</Link>)}
    </nav>
  )
}
export function Empty({ icon = 'check', children }: { icon?: IconName; children: ReactNode }) {
  return <div className="flex items-center gap-3 rounded-card border border-dashed border-control/60 px-4 py-4"><Icon name={icon} className="size-5 text-sand-dark" /><p>{children}</p></div>
}
export function Ruler({ className }: { className?: string }) {
  return <div aria-hidden className={cx('ruler', className)} />
}
export function Logo({ light, className }: { light?: boolean; className?: string }) {
  // Copies at 168 px height: enough for the largest header on a dense screen, a tenth of the original weight.
  // eslint-disable-next-line @next/next/no-img-element -- fixed brand asset, natural ratio
  return <img src={light ? '/brand/logo-light-168.png' : '/brand/logo-168.png'} width={406} height={168} alt="House Check" className={cx('h-10 w-auto', className)} />
}
