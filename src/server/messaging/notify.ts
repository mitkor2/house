import 'server-only'
import type { Tx } from '../db'
import { enqueue } from '../queue'

/** OWNER: messaging agent. Every message the platform sends. */
export type NotifyEvent =
  | { type: 'request.received'; requestId: string } // client (if e-mail) + team
  | { type: 'appointment.confirmed'; appointmentId: string } // client: e-mail with .ics, else SMS; engineer e-mail
  | { type: 'appointment.moved'; appointmentId: string; previousStartsAt: string }
  | { type: 'appointment.cancelled'; appointmentId: string }
  | { type: 'appointment.reminder'; appointmentId: string }
  | { type: 'inspection.submitted'; inspectionId: string } // reviewers, never the engineer
  | { type: 'inspection.returned'; inspectionId: string } // engineer
  /** The link token is minted inside the delivery job, so it is never stored. */
  | { type: 'report.ready'; reportVersionId: string } // client only

/** Writes message_log rows inside the caller's transaction; returns ids for flushMessages(). */
export async function notify(_tx: Tx, _event: NotifyEvent): Promise<string[]> {
  throw new Error('not implemented')
}
/** Call after commit. */
export async function flushMessages(ids: string[]) {
  for (const messageId of ids) await enqueue('message.send', { messageId }, { singletonKey: messageId })
}
