import 'server-only'
import { log } from './log'
import { nightly } from './maintenance'
import { deliverMessage } from './messaging/deliver'
import { boss } from './queue'
import { renderReportPdf } from './report/pdf-job'
import { remindTomorrow } from './scheduling/remind'

/** Handlers live next to their feature; this file only wires them to queues and schedules. */
export async function registerJobs() {
  const b = await boss()
  const run = async (name: string, id: string, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      log.error({ err: e, job: name, id }, 'job failed')
      // pg-boss stores the error it receives; keep row values out of it.
      throw new Error(`${name} failed`, { cause: undefined })
    }
  }
  await b.work<{ messageId: string }>('message.send', async (jobs) => { for (const j of jobs) await run(j.name, j.id, () => deliverMessage(j.data.messageId)) })
  await b.work<{ reportVersionId: string }>('report.pdf', async (jobs) => { for (const j of jobs) await run(j.name, j.id, () => renderReportPdf(j.data.reportVersionId)) })
  await b.work('appointments.remind', async (jobs) => { for (const j of jobs) await run(j.name, j.id, remindTomorrow) })
  await b.work('maintenance.nightly', async (jobs) => { for (const j of jobs) await run(j.name, j.id, nightly) })
  await b.schedule('appointments.remind', '5 * * * *', {}, { tz: 'Europe/Sofia' })
  await b.schedule('maintenance.nightly', '20 3 * * *', {}, { tz: 'Europe/Sofia' })
  log.info('worker ready')
}
