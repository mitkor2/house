import 'server-only'
import { ownOrigins } from '../addresses'
import { forbidden } from '../errors'

/** Server actions are checked by Next. Every state-changing route handler must call this. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (!origin || !ownOrigins().includes(origin)) throw forbidden('Заявката е отхвърлена.')
}
