import { ButtonLink, buttonClass } from '@/components/ui'
import { env } from '@/server/env'
import { siteSettings } from '@/server/site/data'

export const byPhone = () => env().SITE_BOOKING === 'phone'

/** The main button: the request form, or a call when this copy of the site has no platform behind it. */
export async function Book({ pack, variant, className, label }: { pack?: string; variant?: 'primary' | 'secondary'; className?: string; label?: string }) {
  if (!byPhone()) return <ButtonLink href={pack ? `/zayavi?paket=${pack}` : '/zayavi'} variant={variant} className={className} aria-label={label && `Заяви оглед, ${label}`}>Заяви оглед</ButtonLink>
  const { phone } = await siteSettings()
  return <a href={`tel:${phone}`} className={buttonClass(variant, className)} aria-label={label && `Обадете се, ${label}`}>Обадете се</a>
}
