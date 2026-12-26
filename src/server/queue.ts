import 'server-only'
import { PgBoss } from 'pg-boss'
import { env } from './env'
import { log } from './log'

/** Payloads hold ids only, never personal data or tokens. */
export type Jobs = {
  /** Deliver a queued message_log row. */
  'message.send': { messageId: string }
  /** Render and store the PDF of an approved version, then send the client link. */
  'report.pdf': { reportVersionId: string }
  /** Hourly: day-before reminders. */
  'appointments.remind': Record<string, never>
  /** Nightly: retention, expired sessions and rate limits. */
  'maintenance.nightly': Record<string, never>
}
export type JobName = keyof Jobs
export const JOB_NAMES: JobName[] = ['message.send', 'report.pdf', 'appointments.remind', 'maintenance.nightly']

const g = globalThis as { hcBoss?: Promise<PgBoss> }
export function boss(): Promise<PgBoss> {
  return (g.hcBoss ??= (async () => {
    const b = new PgBoss({ connectionString: env().DATABASE_URL, max: 4 })
    b.on('error', (e) => log.error({ err: e }, 'queue error'))
    await b.start()
    for (const name of JOB_NAMES) await b.createQueue(name, { retryLimit: 5, retryDelay: 20, retryBackoff: true })
    return b
  })().catch((e) => { g.hcBoss = undefined; throw e }))
}
/** Call after the transaction commits. The nightly/hourly jobs also pick up rows whose enqueue was lost. */
export async function enqueue<N extends JobName>(name: N, data: Jobs[N], opts: { startAfter?: Date; singletonKey?: string } = {}) {
  await (await boss()).send(name, data, opts)
}
