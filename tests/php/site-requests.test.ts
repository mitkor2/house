/** Twin of tests/integration/site-requests.test.ts for PHP: messages are really written, failures come from a missing table. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashToken } from '@/server/crypto'
import { db } from '@/server/db'
import { addCallRequest, submitRequest } from '@/server/requests/submit'
import { trackRequest } from '@/server/requests/track'
import { seedBase } from '@/server/seed/base'
import { publicPackages } from '@/server/site/data'
import { createUser } from '../helpers/factory'
import { filled, freshPhone } from '../helpers/submission'
import { jobsFor, without } from './broken'

// Somebody has to hear about a new request.
beforeAll(async () => { await seedBase(db); await createUser('admin') })
afterAll(() => db.$disconnect())

const byNumber = (number: string) => db.request.findUniqueOrThrow({ where: { number }, include: { client: true, property: true, partner: true, package: true, events: true } })
const submit = async (over: Parameters<typeof filled>[0] = {}) => byNumber((await submitRequest(filled(over))).number)

describe('submission', () => {
  it('stores the request, its history and the hashed link, then notifies after commit', async () => {
    const r = await submitRequest(filled({ note: 'Измислена бележка', package: 'detailed' }))
    const row = await byNumber(r.number)
    expect(r.number).toMatch(/^HC-\d{4}-\d{4}$/)
    expect(row).toMatchObject({ status: 'new', grossCents: null, package: { level: 'detailed' }, property: { type: null, city: '' }, outOfRegion: false, duplicateOfId: null, internalNote: null, source: 'site', clientNote: 'Измислена бележка' })
    expect(row.events).toMatchObject([{ fromStatus: null, toStatus: 'new', actorId: null }])
    expect(row.trackTokenHash).toBe(hashToken(r.trackPath.slice(3)))
    expect(JSON.stringify(row)).not.toContain(r.trackPath.slice(3))
    const messages = await db.messageLog.findMany({ where: { requestId: row.id } })
    expect(messages.map((m) => m.template)).toContain('team.request_received')
    expect(await jobsFor(messages.map((m) => m.id))).toBe(messages.length)
  })
  it('saves nothing when notifying fails, and keeps the request when only the queue is down', async () => {
    const phone = freshPhone()
    await expect(without('message_log', () => submitRequest(filled({ phone })))).rejects.toThrow()
    expect(await db.client.count({ where: { phone: `+359${phone.slice(1)}` } })).toBe(0)
    expect((await without('jobs', () => submitRequest(filled({ phone })))).number).toMatch(/^HC-/)
  })
  it('keeps a request with an unknown or stopped package', async () => {
    expect(await submit({ package: 'unsure' })).toMatchObject({ packageId: null, grossCents: null })
    expect((await submit()).packageId).toBeNull()
  })
  it('numbers parallel submissions without gaps or repeats', async () => {
    const first = Number((await submit()).number.slice(-4))
    const got = await Promise.all(Array.from({ length: 12 }, () => submitRequest(filled())))
    expect(got.map((r) => Number(r.number.slice(-4))).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => first + 1 + i))
  })
  it('flags a repeated request within 24 hours, even when sent twice at once', async () => {
    const phone = freshPhone()
    const pair = await Promise.all([submitRequest(filled({ phone })), submitRequest(filled({ phone: `+359 ${phone.slice(1)}` }))])
    const rows = await Promise.all(pair.map((r) => byNumber(r.number)))
    const [a, b] = rows.sort((x, y) => x.number.localeCompare(y.number))
    expect([a!.duplicateOfId, b!.duplicateOfId]).toEqual([null, a!.id])
    expect(a!.clientId).toBe(b!.clientId)
    await db.request.updateMany({ where: { clientId: a!.clientId }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } })
    expect((await submit({ phone })).duplicateOfId).toBeNull()
  })
  it('never lets a stranger overwrite the contact behind a known phone', async () => {
    const phone = freshPhone()
    await submit({ phone })
    await db.client.updateMany({ where: { phone: `+359${phone.slice(1)}` }, data: { email: 'first@test.invalid' } })
    const second = await submit({ phone, name: 'Друг Човек' })
    expect(second.client).toMatchObject({ name: 'Тест Купувач', email: 'first@test.invalid' })
    expect(second.internalNote).toContain('Друг Човек')
  })
  it('refuses the honeypot and limits one phone', async () => {
    const before = await db.request.count()
    await expect(submitRequest(filled({ extra: 'http://spam.invalid' }))).rejects.toMatchObject({ code: 'rejected' })
    expect(await db.request.count()).toBe(before)
    const phone = freshPhone()
    for (let i = 0; i < 5; i++) await submitRequest(filled({ phone }))
    await expect(submitRequest(filled({ phone }))).rejects.toMatchObject({ status: 429 })
  })
  it('records the partner behind a link', async () => {
    const partner = await db.partner.create({ data: { code: 'DEMO1', name: 'Измислен партньор', discountCents: 1234 } })
    await db.partner.create({ data: { code: 'STOPPED', name: 'Спрян партньор', active: false } })
    expect(await submit({ ref: 'demo1' })).toMatchObject({ partnerId: partner.id, partnerDiscountCents: 1234, source: 'partner' })
    const off = await submit({ ref: 'STOPPED' })
    expect(off.partnerId).toBeNull()
    expect(off.internalNote).toContain('STOPPED')
  })
})
describe('a request from a phone call', () => {
  it('is written down by an admin and tells nobody', async () => {
    const admin = await createUser('admin')
    const actor = { id: admin.id, roles: ['admin' as const] }
    const { id } = await addCallRequest({ input: { name: 'Тест Обаждане', phone: freshPhone(), note: 'Двустаен' }, actor })
    const row = await db.request.findUniqueOrThrow({ where: { id }, include: { events: true, messages: true } })
    expect(row).toMatchObject({ status: 'new', source: 'phone', consentVersion: 'phone', clientNote: 'Двустаен', messages: [] })
    expect(row.events).toMatchObject([{ toStatus: 'new', actorId: admin.id }])
    expect(await db.auditLog.count({ where: { entityId: id, action: 'request.added' } })).toBe(1)
    await expect(addCallRequest({ input: { name: 'Тест', phone: '1' }, actor })).rejects.toThrow()
    await expect(addCallRequest({ input: { name: 'Тест', phone: freshPhone() }, actor: { id: admin.id, roles: ['engineer'] } })).rejects.toMatchObject({ status: 403 })
  })
})
describe('public data', () => {
  it('holds no internal money or notes', async () => {
    await db.partner.create({ data: { code: 'LEAK', name: 'Измислен', discountCents: 4321 } })
    const e = await createUser('engineer')
    const result = await submitRequest(filled({ ref: 'LEAK' }))
    const row = await byNumber(result.number)
    await db.request.update({ where: { id: row.id }, data: { status: 'returned', engineerFeeCents: 7777, internalNote: 'ВЪТРЕШНО' } })
    const at = (h: number) => new Date(Date.UTC(2031, 0, 7, h))
    await db.appointment.create({ data: { requestId: row.id, engineerId: e.id, createdById: e.id, startsAt: at(8), endsAt: at(10), blockedUntil: at(11) } })
    const view = await trackRequest(result.trackPath.slice(3))
    expect(view).toMatchObject({ number: result.number, title: 'Подготвяме доклада', visit: { startsAt: at(8) } })
    const everything = JSON.stringify([result, view, await publicPackages()])
    for (const secret of ['4321', '7777', 'ВЪТРЕШНО', 'netCents', '15000,', 'fee', 'discount', 'returned', e.id]) expect(everything.replace(/"area\w+":\d+/g, ''), secret).not.toContain(secret)
  })
  it('promises an e-mail only to a client who has one', async () => {
    for (const [email, text] of [['klient@demo.invalid', 'на имейла си'], ['', 'Нужен ни е Ваш имейл']] as const) {
      const r = await submitRequest(filled())
      await db.request.update({ where: { number: r.number }, data: { status: 'approved', client: { update: { email: email || null } } } })
      const view = await trackRequest(r.trackPath.slice(3))
      expect(view!.text).toContain(text)
      expect(JSON.stringify(view)).not.toContain('klient@')
    }
  })
  it('hides an hour that is not confirmed and unknown links', async () => {
    const r = await submitRequest(filled())
    expect(await trackRequest(r.trackPath.slice(3))).toMatchObject({ stage: 0, visit: null })
    expect(await trackRequest('x'.repeat(43))).toBeNull()
    expect(await trackRequest('../admin')).toBeNull()
  })
})
