import 'server-only'
import { env } from '../env'
import { forbidden } from '../errors'

/** Server actions are checked by Next. Every state-changing route handler must call this. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  const own = [env().APP_URL, env().TEST_ORIGIN].flatMap((u) => (u ? [new URL(u).origin] : []))
  if (!origin || !own.includes(origin)) throw forbidden('Заявката е отхвърлена.')
}
