import 'server-only'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import nodemailer from 'nodemailer'
import { env } from '../env'

export type Mail = { to: string; subject: string; text: string; html?: string; ics?: { method: 'REQUEST' | 'CANCEL'; content: string } }
export interface Mailer { send(mail: Mail): Promise<void> }
export interface SmsSender { send(sms: { to: string; text: string }): Promise<void> }

const OUTBOX = path.resolve('.data/outbox')
async function drop(kind: string, data: unknown) {
  await mkdir(OUTBOX, { recursive: true })
  await writeFile(path.join(OUTBOX, `${Date.now()}-${kind}-${randomUUID()}.json`), JSON.stringify(data, null, 2))
}
class SmtpMailer implements Mailer {
  // A provider with a login is always reached over TLS; only the local mailbox works without one.
  private t = nodemailer.createTransport({
    host: env().SMTP_HOST, port: env().SMTP_PORT, secure: env().SMTP_PORT === 465, requireTLS: !!env().SMTP_USER,
    auth: env().SMTP_USER ? { user: env().SMTP_USER, pass: env().SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  })
  async send(m: Mail) {
    await this.t.sendMail({
      from: env().MAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html,
      icalEvent: m.ics && { method: m.ics.method, filename: 'ogled.ics', content: m.ics.content },
    })
  }
}
/** Writes to .data/outbox instead of sending. */
class FileMailer implements Mailer { send(m: Mail) { return drop('mail', m) } }
class FakeSms implements SmsSender { send(s: { to: string; text: string }) { return drop('sms', s) } }

let m: Mailer | undefined
let s: SmsSender | undefined
export const mailer = () => (m ??= env().MAIL_DRIVER === 'smtp' ? new SmtpMailer() : new FileMailer())
/** The real provider is chosen before launch; add it here behind SMS_DRIVER. */
export const smsSender = () => (s ??= new FakeSms())
