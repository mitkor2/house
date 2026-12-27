import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { hashToken, trackToken } from '@/server/crypto'
import { db } from '@/server/db'
import { deliverMessage } from '@/server/messaging/deliver'
import { flushMessages, notify, type NotifyEvent } from '@/server/messaging/notify'
import type { Mail } from '@/server/messaging/providers'
import { cancelActiveAppointment, confirmAppointment } from '@/server/scheduling/appointments'
import { setSetting } from '@/server/settings'
import { createUser } from '../helpers/factory'
import { hour, inspectionFor, reportFor, requestReady, sessionFor } from '../helpers/visits'

const m = vi.hoisted(() => ({ mails: [] as Mail[], sms: [] as { to: string; text: string }[], fail: { times: 0 }, tokens: [] as string[], enqueue: vi.fn(async (..._a: unknown[]) => {}) }))
vi.mock('@/server/queue', () => ({ enqueue: m.enqueue }))
vi.mock('@/server/messaging/providers', () => {
  const guard = async () => {
    await new Promise((r) => setTimeout(r, 30))
    if (m.fail.times-- > 0) throw Object.assign(new Error('550 mailbox client@secret refused'), { code: 'EENVELOPE' })
  }
  return { mailer: () => ({ send: async (x: Mail) => { await guard(); m.mails.push(x) } }), smsSender: () => ({ send: async (x: { to: string; text: string }) => { await guard(); m.sms.push(x) } }) }
})
/** Same contract as the report agent's function. */
vi.mock('@/server/report/links', () => ({
  createReportLink: async (tx: typeof db, a: { reportId: string; kind: 'client' }) => {
    const token = randomUUID()
    m.tokens.push(token)
    const l = await tx.reportLink.create({ data: { ...a, tokenHash: hashToken(token) } })
    return { linkId: l.id, url: `${process.env.APP_URL}/r/${token}` }
  },
}))
beforeEach(() => { m.mails.length = 0; m.sms.length = 0; m.tokens.length = 0; m.fail.times = 0 })
afterAll(() => db.$disconnect())
const send = async (e: NotifyEvent) => {
  const ids = await db.$transaction((tx) => notify(tx, e))
  for (const id of ids) await deliverMessage(id)
  return ids
}
const unfold = (s: string) => s.replace(/\r\n /g, '')

async function visit(o: Parameters<typeof requestReady>[0] = {}) {
  const admin = await sessionFor('admin')
  const engineer = await createUser('engineer')
  const r = await requestReady(o)
  const { appointmentId } = await confirmAppointment({ requestId: r.id, engineerId: engineer.id, startsAt: hour('10:00'), actor: admin })
  return { admin, engineer, r, appointmentId }
}
const deliverAll = async (requestId: string) => { for (const x of await db.messageLog.findMany({ where: { requestId, status: 'queued' }, orderBy: { createdAt: 'asc' } })) await deliverMessage(x.id) }

describe('delivery', () => {
  it('sends the confirmation once, even for parallel and repeated jobs', async () => {
    const { r } = await visit()
    const row = await db.messageLog.findFirstOrThrow({ where: { requestId: r.id, template: 'client.appointment_confirmed' } })
    await Promise.all([1, 2, 3, 4].map(() => deliverMessage(row.id)))
    await deliverMessage(row.id)
    expect(m.mails).toHaveLength(1)
    const mail = m.mails[0]!
    expect(mail.to).toBe(r.client.email)
    expect(mail.text).toContain('Адрес: ул. Измислена 12, Лозенец, София')
    expect(mail.text).toContain('Дата: 07.01.2031\nЧас: 10:00')
    expect(mail.text).toContain(`/z/${trackToken(r.id)}`)
    expect(mail.html).toContain(`href="http`)
    const ics = unfold(mail.ics!.content)
    expect(mail.ics!.method).toBe('REQUEST')
    expect(ics).toContain(`UID:${r.id}\r\nSEQUENCE:0`)
    expect(ics).toContain('DTSTART:20310107T080000Z')
    const after = await db.messageLog.findUniqueOrThrow({ where: { id: row.id } })
    expect(after).toMatchObject({ status: 'sent', error: null })
    expect(after.sentAt).not.toBeNull()
  })
  it('records failures without quoting the provider, throws for a retry and then succeeds', async () => {
    const { r } = await visit()
    const { id } = await db.messageLog.findFirstOrThrow({ where: { requestId: r.id, template: 'client.appointment_confirmed' } })
    m.fail.times = 2
    await expect(deliverMessage(id)).rejects.toThrow()
    await expect(deliverMessage(id)).rejects.toThrow()
    expect(await db.messageLog.findUnique({ where: { id } })).toMatchObject({ status: 'failed', error: 'опит 2: EENVELOPE' })
    await deliverMessage(id)
    expect(m.mails).toHaveLength(1)
    expect(await db.messageLog.findUnique({ where: { id } })).toMatchObject({ status: 'sent' })
  })
  it('uses one UID and a growing sequence through move and cancel, and skips what is obsolete', async () => {
    const { admin, engineer, r } = await visit()
    await confirmAppointment({ requestId: r.id, engineerId: engineer.id, startsAt: hour('14:00'), actor: admin })
    await deliverAll(r.id)
    expect(m.mails.map((x) => x.subject).some((s) => s.startsWith('Потвърден оглед'))).toBe(false)
    expect(await db.messageLog.count({ where: { requestId: r.id, status: 'failed', error: { contains: 'вече е променен' } } })).toBe(2)
    expect(unfold(m.mails.find((x) => x.to === r.client.email)!.ics!.content)).toContain(`UID:${r.id}\r\nSEQUENCE:1`)
    m.mails.length = 0
    await flushMessages(await db.$transaction((tx) => cancelActiveAppointment(tx, r.id)))
    await deliverAll(r.id)
    expect(m.mails).toHaveLength(2)
    for (const x of m.mails) {
      expect(x.ics!.method).toBe('CANCEL')
      expect(unfold(x.ics!.content)).toMatch(new RegExp(`METHOD:CANCEL[^]*UID:${r.id}\r\nSEQUENCE:2[^]*STATUS:CANCELLED`))
    }
  })
  it('withdraws the visit from the calendar of an engineer who was replaced', async () => {
    const { admin, engineer, r } = await visit()
    await confirmAppointment({ requestId: r.id, engineerId: (await createUser('engineer')).id, startsAt: hour('14:00'), actor: admin })
    await deliverAll(r.id)
    const mine = m.mails.filter((x) => x.to === engineer.email)
    expect(mine).toHaveLength(1)
    expect(mine[0]!.ics!.method).toBe('CANCEL')
    expect(unfold(mine[0]!.ics!.content)).toContain('SEQUENCE:1\r\n')
    expect(mine[0]!.text).toContain('в 10:00')
  })
  it('falls back to a short SMS without e-mail', async () => {
    const { r } = await visit({ email: null, address: 'ул. Много Дълга Измислена Улица С Още Думи 128, вход А, етаж 5' })
    await deliverAll(r.id)
    expect(m.sms).toHaveLength(1)
    expect(m.sms[0]!.to).toBe(r.client.phone)
    expect(m.sms[0]!.text).toContain('07.01.2031 в 10:00')
    expect(m.sms[0]!.text.length).toBeLessThanOrEqual(201) // three Cyrillic segments
  })
  it('escapes the client text and never links foreign addresses', async () => {
    const r = await requestReady()
    await db.client.update({ where: { id: r.clientId }, data: { name: '<img src=x onerror=1> Вижте: https://evil.invalid/x' } })
    await send({ type: 'request.received', requestId: r.id })
    expect(m.mails.length).toBeGreaterThan(1)
    for (const x of m.mails) {
      expect(x.html).not.toContain('<img src=x')
      expect(x.html).not.toMatch(/href="[^"]*evil/)
    }
  })
  it('uses edited templates and keeps the report link in them', async () => {
    await setSetting('messageTemplates', { 'client.request_received': { subject: 'Тема {номер}', body: 'Текст {име} {непознато}' }, 'client.report_ready': { subject: '', body: 'Без линк' } })
    try {
      const r = await requestReady({ status: 'approved' })
      await send({ type: 'request.received', requestId: r.id })
      expect(m.mails.find((x) => x.to === r.client.email)).toMatchObject({ subject: `Тема ${r.number}`, text: 'Текст Тест Клиент {непознато}' })
      const e = await createUser('engineer')
      const { versions } = await reportFor((await inspectionFor(r.id, e.id)).id, e.id)
      await send({ type: 'report.ready', reportVersionId: versions[0]!.id })
      expect(m.mails.at(-1)!.text).toContain(`Вижте доклада: ${process.env.APP_URL}/r/`)
    } finally { await setSetting('messageTemplates', {}) }
  })
})

describe('report.ready', () => {
  async function approved(status: 'approved' | 'in_review' = 'approved', versions = 1) {
    const e = await createUser('engineer')
    const r = await requestReady({ status })
    const rep = await reportFor((await inspectionFor(r.id, e.id)).id, e.id, versions)
    return { r, ...rep }
  }
  it('goes only to the client, with a link minted at sending and rolled back on failure', async () => {
    const { r, report, versions } = await approved()
    const event = { type: 'report.ready', reportVersionId: versions[0]!.id } as const
    const [id, ...rest] = await db.$transaction((tx) => notify(tx, event))
    expect(rest).toEqual([])
    m.fail.times = 1
    await expect(deliverMessage(id!)).rejects.toThrow()
    expect(await db.reportLink.count({ where: { reportId: report.id } })).toBe(0)
    await deliverMessage(id!)
    expect(await db.reportLink.count({ where: { reportId: report.id } })).toBe(1)
    expect(m.mails.map((x) => x.to)).toEqual([r.client.email])
    expect(m.mails[0]!.text).toContain(m.tokens[1])
    expect(await db.$transaction((tx) => notify(tx, event))).toEqual([]) // already sent
  })
  it('is refused when the report is back in review, superseded or the address changed', async () => {
    const a = await approved('in_review')
    await send({ type: 'report.ready', reportVersionId: a.versions[0]!.id })
    const b = await approved('approved', 2)
    await send({ type: 'report.ready', reportVersionId: b.versions[0]!.id })
    const c = await approved()
    const ids = await db.$transaction((tx) => notify(tx, { type: 'report.ready', reportVersionId: c.versions[0]!.id }))
    await db.client.update({ where: { id: c.r.clientId }, data: { email: 'new@client.invalid' } })
    await deliverMessage(ids[0]!)
    expect(m.mails).toEqual([])
    await send({ type: 'report.ready', reportVersionId: c.versions[0]!.id })
    expect(m.mails.map((x) => x.to)).toEqual(['new@client.invalid'])
  })
  it('is not sent without an e-mail', async () => {
    const { r, versions } = await approved()
    await db.client.update({ where: { id: r.clientId }, data: { email: null } })
    expect(await db.$transaction((tx) => notify(tx, { type: 'report.ready', reportVersionId: versions[0]!.id }))).toEqual([])
  })
})

describe('staff messages', () => {
  it('submitted goes to the admins but never to the engineer, again after a second submit', async () => {
    const both = await createUser('engineer', 'admin')
    const reviewer = await createUser('admin')
    const inspector = await createUser('engineer')
    const r = await requestReady({ status: 'submitted' })
    const i = await inspectionFor(r.id, both.id)
    for (let n = 0; n < 2; n++) {
      m.mails.length = 0
      await db.requestEvent.create({ data: { requestId: r.id, toStatus: 'submitted' } })
      await send({ type: 'inspection.submitted', inspectionId: i.id })
      expect(m.mails.map((x) => x.to)).toContain(reviewer.email)
      expect(m.mails.map((x) => x.to)).not.toContain(both.email)
      expect(m.mails.map((x) => x.to)).not.toContain(inspector.email)
    }
    await db.requestEvent.create({ data: { requestId: r.id, toStatus: 'returned', note: 'Липсва снимка' } })
    m.mails.length = 0
    await send({ type: 'inspection.returned', inspectionId: i.id })
    expect(m.mails.map((x) => x.to)).toEqual([both.email])
    expect(m.mails[0]!.text).toContain('Липсва снимка')
  })
})

describe('privacy of everything stored and sent', () => {
  it('no money, internal note or token', async () => {
    const { admin, engineer, r, appointmentId } = await visit()
    await send({ type: 'request.received', requestId: r.id })
    await send({ type: 'appointment.reminder', appointmentId })
    await deliverAll(r.id)
    await confirmAppointment({ requestId: r.id, engineerId: engineer.id, startsAt: hour('14:00'), actor: admin })
    await deliverAll(r.id)
    const engineerMail = m.mails.find((x) => x.to === engineer.email)!
    expect(engineerMail.text).toContain('ул. Измислена 12')
    expect(engineerMail.text).toContain('10:00')
    expect(engineerMail.text).not.toContain('/z/')
    const stored = JSON.stringify(await db.messageLog.findMany())
    const sent = JSON.stringify([m.mails, m.sms])
    expect(m.mails.length).toBeGreaterThan(6)
    for (const s of [stored, sent]) {
      expect(s).not.toMatch(/77[.,]77|(?<![\w-])(7777|9332)(?![\w-])|93[.,]32|СЕКРЕТ|€/)
    }
    expect(stored).not.toContain('/z/')
    expect(stored).not.toContain(trackToken(r.id))
    expect(stored).not.toContain('/r/')
  })
})
