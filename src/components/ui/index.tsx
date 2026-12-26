import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { SEVERITY_LABEL } from '@/domain/labels'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

const VARIANT = {
  primary: 'bg-navy text-white hover:bg-navy-soft',
  secondary: 'border border-navy text-navy bg-white hover:bg-warm',
  quiet: 'text-navy underline underline-offset-4 hover:decoration-2',
  danger: 'bg-sev-red text-white hover:brightness-90',
} as const
export const buttonClass = (variant: keyof typeof VARIANT = 'primary', className?: string) =>
  cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-5 py-2.5 text-center font-semibold transition disabled:opacity-50 disabled:pointer-events-none', VARIANT[variant], className)

export function Button({ variant, className, type = 'button', ...p }: ComponentProps<'button'> & { variant?: keyof typeof VARIANT }) {
  return <button type={type} className={buttonClass(variant, className)} {...p} />
}
export function ButtonLink({ variant, className, ...p }: ComponentProps<typeof Link> & { variant?: keyof typeof VARIANT }) {
  return <Link className={buttonClass(variant, className)} {...p} />
}
export const inputClass = 'block min-h-12 w-full rounded-md border border-[#8a93a0] bg-white px-3 py-2 text-base text-navy placeholder:text-[#6b7683] aria-invalid:border-sev-red aria-invalid:border-2'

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
        {error && <p role="alert" className="text-sm font-semibold text-sev-red">{error}</p>}
      </div>
    </div>
  )
}
export function Card({ className, ...p }: ComponentProps<'div'>) {
  return <div className={cx('rounded-card border border-line bg-white p-4 sm:p-6', className)} {...p} />
}
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  const t = { info: 'border-sand bg-warm', warn: 'border-sev-yellow bg-[#fdf6e3]', error: 'border-sev-red bg-[#fbeeee]', ok: 'border-sev-green bg-[#edf5f0]' }[tone]
  return <div role={tone === 'error' ? 'alert' : 'status'} className={cx('border-l-4 px-4 py-3 text-navy', t)}>{children}</div>
}
/** Severity always carries the word, never colour alone. */
export function SeverityBadge({ severity }: { severity: keyof typeof SEVERITY_LABEL }) {
  const t = { red: 'bg-sev-red text-white', yellow: 'bg-sev-yellow text-navy', green: 'bg-sev-green text-white', info: 'bg-warm-2 text-navy' }[severity]
  return <span className={cx('inline-block shrink-0 whitespace-nowrap rounded px-2.5 py-0.5 text-sm font-semibold', t)}>{SEVERITY_LABEL[severity]}</span>
}
export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-block shrink-0 whitespace-nowrap rounded bg-warm-2 px-2.5 py-0.5 text-sm font-semibold text-navy', className)}>{children}</span>
}
export function Ruler({ className }: { className?: string }) {
  return <div aria-hidden className={cx('ruler', className)} />
}
export function Logo({ light, className }: { light?: boolean; className?: string }) {
  // Copies at 168 px height: enough for the largest header on a dense screen, a tenth of the original weight.
  // eslint-disable-next-line @next/next/no-img-element -- fixed brand asset, natural ratio
  return <img src={light ? '/brand/logo-light-168.png' : '/brand/logo-168.png'} width={406} height={168} alt="House Check" className={cx('h-10 w-auto', className)} />
}
