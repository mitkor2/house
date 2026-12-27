import 'server-only'
import { enforceIp } from '../rate-limit'
import { trackRequest } from '../requests/track'
import { getSetting } from '../settings'

/** /z/[token]: too many tries from one address show a notice instead of the request. */
export async function trackPage(token: string) {
  const phone = await getSetting('contactPhone')
  const limited = await enforceIp('track-ip', 120, 600).then(() => false, () => true)
  return { phone, limited, view: limited ? null : await trackRequest(token) }
}
