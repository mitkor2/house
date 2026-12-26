import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { hashToken } from '@/server/crypto'
import { db } from '@/server/db'
import { flushMessages, notify } from '@/server/messaging/notify'
import { submitRequest } from '@/server/requests/submit'
import { trackRequest } from '@/server/requests/track'
import { seedBase } from '@/server/seed/base'
import { publicPackages } from '@/server/site/data'
import { savePriceRules } from '@/server/config/prices'
import { createUser } from '../helpers/factory'
import { filled, freshPhone, nextTuesday } from '../helpers/submission'

vi.mock('@/server/messaging/notify', () => ({ notify: vi.fn(async () => ['m1']), flushMessages: vi.fn(async () => {}) }))
beforeAll(() => seedBase(db))
beforeEach(() => vi.clearAllMocks())
afterAll(() => db.$disconnect())

const byNumber = (number: string) => db.request.findUniqueOrThrow({ where: { number }, include: { client: true, property: true, partner: true, package: true, events: true } })
const submit = async (over: Parameters<typeof filled>[0] = {}) => byNumber((await submitRequest(filled(over))).number)

describe('submission', () => {
  it('stores the request, its history and the hashed link, then notifies after commit', async () => {
    const r = await submitRequest(filled({ email: 'Buyer@Test.invalid', note: 'Измислена бележка' }))
    const row = await byNumber(r.number)
    expect(r.number).toMatch(/^HC-\d{4}-\d{4}$/)
    expect(row).toMatchObject({ status: 'new', grossCents: 18_000, netCents: 15_000, vatRateBp: 2000, outOfRegion: false, duplicateOfId: null, internalNote: null, source: 'site', clientNote: 'Измислена бележка' })
    expect(row.preferredSlots).toEqual([{ date: nextTuesday(), part: 'morning' }])
    expect(row.events).toMatchObject([{ fromStatus: null, toStatus: 'new', actorId: null }])
    expect(row.client.email).toBe('buyer@test.invalid')
    expect(row.trackTokenHash).toBe(hashToken(r.trackPath.slice(3)))
    expect(JSON.stringify(row)).not.toContain(r.trackPath.slice(3))
    expect(notify).toHaveBeenCalledWith(expect.anything(), { type: 'request.received', requestId: row.id })
    expect(flushMessages).toHaveBeenCalledWith(['m1'])
  })
  it('saves nothing when notifying fails, and keeps the request when only the queue is down', async () => {
    const phone = freshPhone()
    vi.mocked(notify).mockRejectedValueOnce(new Error('x'))
    await expect(submitRequest(filled({ phone }))).rejects.toThrow()
    expect(await db.client.count({ where: { phone: `+359${phone.slice(1)}` } })).toBe(0)
    vi.mocked(flushMessages).mockRejectedValueOnce(new Error('x'))
    expect((await submitRequest(filled({ phone }))).number).toMatch(/^HC-/)
  })
  it.each([['150', 18_000], ['151', 20_400]])('prices an apartment of %s m²', async (area, gross) => {
    expect((await submit({ area })).grossCents).toBe(gross)
  })
  it('keeps the submitted price when the price list changes later', async () => {
    const admin = await createUser('admin')
    const pkg = await db.package.findUniqueOrThrow({ where: { level: 'full' } })
    await savePriceRules(admin.id, pkg.id, [{ propertyType: 'apartment', areaOverDm2: null, areaUpToDm2: null, netCents: 30_000 }])
    const r = await submit({ package: 'full' })
    await savePriceRules(admin.id, pkg.id, [])
    expect((await byNumber(r.number)).grossCents).toBe(36_000)
    const later = await submit({ package: 'full' })
    expect([later.netCents, later.vatRateBp, later.grossCents]).toEqual([null, null, null])
  })
  it('accepts „Не съм сигурен“ without package and price', async () => {
    expect(await submit({ package: 'unsure', asap: true })).toMatchObject({ packageId: null, grossCents: null, asap: true, preferredSlots: [] })
  })
  it('numbers parallel submissions without gaps or repeats', async () => {
    const first = Number((await submit()).number.slice(-4))
    const got = await Promise.all(Array.from({ length: 12 }, () => submitRequest(filled())))
    expect(got.map((r) => Number(r.number.slice(-4))).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => first + 1 + i))
  })
  it('flags a repeated request within 24 hours, even when sent twice at once', async () => {
    const phone = freshPhone()
    const pair = await Promise.all([submitRequest(filled({ phone })), submitRequest(filled({ phone: `+359 ${phone.slice(1)}`, address: 'улица Примерна №1' }))])
    const rows = await Promise.all(pair.map((r) => byNumber(r.number)))
    const [a, b] = rows.sort((x, y) => x.number.localeCompare(y.number))
    expect([a!.duplicateOfId, b!.duplicateOfId]).toEqual([null, a!.id])
    expect(a!.clientId).toBe(b!.clientId)
    expect((await submit({ phone, address: 'ул. Друга 9' })).duplicateOfId).toBeNull()
    await db.request.updateMany({ where: { clientId: a!.clientId }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } })
    expect((await submit({ phone })).duplicateOfId).toBeNull()
  })
  it('never lets a stranger overwrite the contact behind a known phone', async () => {
    const phone = freshPhone()
    await submit({ phone, email: 'first@test.invalid' })
    const second = await submit({ phone, name: 'Друг Човек', email: 'other@test.invalid', address: 'ул. Друга 2' })
    expect(second.client).toMatchObject({ name: 'Тест Купувач', email: 'first@test.invalid' })
    expect(second.internalNote).toContain('Друг Човек')
    expect(second.internalNote).toContain('other@test.invalid')
  })
  it('accepts and labels a place outside the region', async () => {
    expect((await submit({ city: 'Пловдив' })).outOfRegion).toBe(true)
  })
  it('refuses the honeypot and limits one phone', async () => {
    const before = await db.request.count()
    await expect(submitRequest(filled({ extra: 'http://spam.invalid' }))).rejects.toMatchObject({ code: 'rejected' })
    expect(await db.request.count()).toBe(before)
    const phone = freshPhone()
    for (let i = 0; i < 5; i++) await submitRequest(filled({ phone, address: `ул. Примерна ${i}` }))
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
      const r = await submitRequest(filled({ email }))
      await db.request.update({ where: { number: r.number }, data: { status: 'approved' } })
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
