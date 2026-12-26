import 'server-only'
import { ZodError } from 'zod'
import { log } from './log'

/** An error whose message is safe and useful to show (in Bulgarian). */
export class AppError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429, message: string, public code = 'error') {
    super(message)
    this.name = 'AppError'
  }
}
export const notFound = () => new AppError(404, 'Не е намерено.', 'not_found')
export const forbidden = (m = 'Нямате права за това действие.') => new AppError(403, m, 'forbidden')

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string; code: string; fields?: Record<string, string> }

export function toResult(e: unknown): { ok: false; error: string; code: string; status: number; fields?: Record<string, string> } {
  // redirect()/notFound() from Next signal through thrown errors.
  if (e && typeof e === 'object' && 'digest' in e && String(e.digest).startsWith('NEXT_')) throw e
  if (e instanceof AppError) return { ok: false, error: e.message, code: e.code, status: e.status }
  if (e instanceof ZodError)
    return {
      ok: false, code: 'invalid', status: 422, error: 'Проверете въведените данни.',
      fields: Object.fromEntries(e.issues.map((i) => [i.path.join('.'), i.message])),
    }
  log.error({ err: e }, 'unexpected error')
  return { ok: false, error: 'Нещо се обърка. Опитайте отново.', code: 'unexpected', status: 500 }
}

/** Wrap every server action body. */
export async function action<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const { ok, error, code, fields } = toResult(e)
    return { ok, error, code, fields }
  }
}
/** Wrap every route handler body. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    const { status, ...r } = toResult(e)
    return Response.json(r, { status })
  }
}
