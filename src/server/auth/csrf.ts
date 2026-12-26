import 'server-only'
import { env } from '../env'
import { forbidden } from '../errors'

/** Server actions are checked by Next. Every state-changing route handler must call this. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (origin !== new URL(env().APP_URL).origin) throw forbidden('Заявката е отхвърлена.')
}
