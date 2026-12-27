import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/domain/workflow'
import { db } from '@/server/db'
import { loadRequest } from '@/server/requests/detail'
import { filtersSchema } from '@/domain/request-filters'
import { listRequests, requestCounts } from '@/server/requests/list'
import { applyPrice, priceState, setManualPrice, updateDetails, updateInternal } from '@/server/requests/update'
import { seedBase } from '@/server/seed/base'
import { createRequest, createUser } from '../helpers/factory'
import { inspectionFor, reportFor } from '../helpers/visits'

let admin: { id: string; roles: Role[] }
let packages: Record<string, string>
beforeAll(async () => {
  await seedBase(db)
  admin = { id: (await createUser('admin')).id, roles: ['admin'] }
  packages = Object.fromEntries((await db.package.findMany()).map((p) => [p.level, p.id]))
})
afterAll(() => db.$disconnect())
const load = (id: string) => db.request.findUniqueOrThrow({ where: { id }, include: { client: true, property: true } })
async function priced(areaDm2 = 15_000) {
  const r = await createRequest({ areaDm2 })
  await db.request.update({ where: { id: r.id }, data: { packageId: packages.detailed, netCents: 15_000, vatRateBp: 2000, grossCents: 18_000 } })
  return r.id
}

describe('price snapshot', () => {
  it('the first price comes by itself once everything is known', async () => {
    const { id } = await createRequest()
    await db.request.update({ where: { id }, data: { property: { update: { data: { type: null, city: '', areaDm2: null } } } } })
    await updateDetails({ requestId: id, input: { packageId: packages.detailed }, actor: admin })
    expect(await priceState(id)).toMatchObject({ agreed: null, missing: 'type' })
    await updateDetails({ requestId: id, input: { type: 'apartment', city: 'Пловдив' }, actor: admin })
    expect(await priceState(id)).toMatchObject({ agreed: null, missing: 'area' })
    expect((await load(id)).outOfRegion).toBe(true)
    await updateDetails({ requestId: id, input: { area: '151', city: 'София' }, actor: admin })
    expect(await load(id)).toMatchObject({ netCents: 17_000, vatRateBp: 2000, grossCents: 20_400, outOfRegion: false })
  })
  it('never changes by itself; the admin applies the new price', async () => {
    const id = await priced()
    expect((await priceState(id)).canApply).toBe(false)
    await updateDetails({ requestId: id, input: { area: '151' }, actor: admin })
    expect((await load(id)).grossCents).toBe(18_000)
    expect(await priceState(id)).toMatchObject({ agreed: { grossCents: 18_000 }, current: { grossCents: 20_400 }, canApply: true })
    await expect(applyPrice({ requestId: id, expectedGrossCents: 99, actor: admin })).rejects.toMatchObject({ code: 'price_changed' })
    expect((await load(id)).grossCents).toBe(18_000)
    await applyPrice({ requestId: id, expectedGrossCents: 20_400, actor: admin })
    expect(await load(id)).toMatchObject({ netCents: 17_000, vatRateBp: 2000, grossCents: 20_400 })
    expect(await db.auditLog.findFirst({ where: { entityId: id, action: 'request.price_applied' } })).toMatchObject({ actorId: admin.id, details: { fromGrossCents: 18_000, toGrossCents: 20_400 } })
    await expect(applyPrice({ requestId: id, expectedGrossCents: 20_400, actor: admin })).rejects.toMatchObject({ status: 409 })
  })
  it('a package without prices gives „По запитване“ only after the admin applies it', async () => {
    const id = await priced()
    await updateDetails({ requestId: id, input: { packageId: packages.full }, actor: admin })
    expect(await load(id)).toMatchObject({ packageId: packages.full, grossCents: 18_000 })
    await applyPrice({ requestId: id, expectedGrossCents: null, actor: admin })
    expect(await load(id)).toMatchObject({ netCents: null, vatRateBp: null, grossCents: null })
  })
  it('takes the price agreed by phone when the package has none', async () => {
    const { id } = await createRequest()
    await db.request.update({ where: { id }, data: { packageId: packages.full } })
    await updateDetails({ requestId: id, input: { area: '' }, actor: admin })
    // No rule to calculate from, so the missing area does not matter.
    expect(await priceState(id)).toMatchObject({ agreed: null, missing: null, canSetManual: true, canApply: false })
    for (const price of ['', '0', '-5', 'много', '100001']) await expect(setManualPrice({ requestId: id, price, expectedGrossCents: null, actor: admin }), price).rejects.toThrow()
    await setManualPrice({ requestId: id, price: '250', expectedGrossCents: null, actor: admin })
    expect(await load(id)).toMatchObject({ netCents: 20_833, vatRateBp: 2000, grossCents: 25_000, priceManual: true })
    expect(await priceState(id)).toMatchObject({ manual: true, canSetManual: true, canApply: false })
    await expect(setManualPrice({ requestId: id, price: '300', expectedGrossCents: null, actor: admin })).rejects.toMatchObject({ code: 'price_changed' })
    expect((await loadRequest(id))!.history.map((h) => h.title)).toContain('Договорена цена: 250 € (преди по запитване)')

    // Another package without a price: the amount stays, but has to be confirmed again.
    await updateDetails({ requestId: id, input: { packageId: packages.basic }, actor: admin })
    expect(await priceState(id)).toMatchObject({ agreed: { grossCents: 25_000 }, manual: false, canSetManual: true, canApply: true })
    // A package with a price: only the calculated one.
    await updateDetails({ requestId: id, input: { packageId: packages.detailed, area: '100' }, actor: admin })
    await expect(setManualPrice({ requestId: id, price: '1', expectedGrossCents: 25_000, actor: admin })).rejects.toMatchObject({ status: 409 })
    await applyPrice({ requestId: id, expectedGrossCents: 18_000, actor: admin })
    expect(await load(id)).toMatchObject({ grossCents: 18_000, priceManual: false })
  })
  it('an agreed price is closed after approval', async () => {
    const { id } = await createRequest()
    await db.request.update({ where: { id }, data: { packageId: packages.full, status: 'sent' } })
    await expect(setManualPrice({ requestId: id, price: '250', expectedGrossCents: null, actor: admin })).rejects.toMatchObject({ status: 409 })
  })
  it('stays closed while an approved report is being corrected', async () => {
    const id = await priced(15_100)
    const engineer = await createUser('engineer')
    await reportFor((await inspectionFor(id, engineer.id)).id, admin.id)
    await db.request.update({ where: { id }, data: { status: 'in_review' } })
    expect(await priceState(id)).toMatchObject({ canApply: false, canSetManual: false, current: { grossCents: 20_400 } })
    await expect(applyPrice({ requestId: id, expectedGrossCents: 20_400, actor: admin })).rejects.toMatchObject({ status: 409 })
  })
  it('missing details never offer to erase a price', async () => {
    const id = await priced()
    await updateDetails({ requestId: id, input: { area: '' }, actor: admin })
    expect(await priceState(id)).toMatchObject({ missing: 'area', canApply: false, agreed: { grossCents: 18_000 } })
  })
})

describe('details', () => {
  it('saves only what was sent', async () => {
    const id = await priced()
    await updateDetails({ requestId: id, input: { address: ' ул. Примерна 1 ', hasGas: false, floor: '-1', email: 'client@test.invalid', accessBy: 'broker' }, actor: admin })
    await Promise.all([
      updateDetails({ requestId: id, input: { entranceBell: 'Б, 12' }, actor: admin }),
      updateDetails({ requestId: id, input: { parkingNote: 'Синя зона' }, actor: admin }),
    ])
    expect(await load(id)).toMatchObject({
      accessBy: 'broker', packageId: packages.detailed, client: { email: 'client@test.invalid' },
      property: { address: 'ул. Примерна 1', hasGas: false, hasTerrace: null, floor: -1, entranceBell: 'Б, 12', parkingNote: 'Синя зона', areaDm2: 15_000 },
    })
    const rows = await db.auditLog.findMany({ where: { entityId: id } })
    expect(JSON.stringify(rows.map((r) => r.details))).not.toMatch(/Примерна|test\.invalid/)
  })
  it('refuses bad values and unknown fields', async () => {
    const id = await priced()
    for (const input of [{ area: 'много' }, { area: '0' }, { floor: '1,5' }, { email: 'не е имейл' }, { city: ' ' }, { grossCents: 1 }, { packageId: 'x' }])
      await expect(updateDetails({ requestId: id, input: input as never, actor: admin }), JSON.stringify(input)).rejects.toThrow()
    await expect(updateDetails({ requestId: id, input: { packageId: randomUUID() }, actor: admin })).rejects.toMatchObject({ status: 422 })
  })
  it('locks the package once the inspection has started', async () => {
    const id = await priced()
    await db.request.update({ where: { id }, data: { status: 'in_progress' } })
    await expect(updateDetails({ requestId: id, input: { packageId: packages.basic }, actor: admin })).rejects.toMatchObject({ status: 409 })
    await updateDetails({ requestId: id, input: { parkingNote: 'Двор' }, actor: admin })
  })
  it('keeps internal money exact in cents', async () => {
    const id = await priced()
    await updateInternal({ requestId: id, input: { engineerFee: '45,50', partnerDiscount: '10', internalNote: 'Вътрешно' }, actor: admin })
    expect(await load(id)).toMatchObject({ engineerFeeCents: 4550, partnerDiscountCents: 1000, internalNote: 'Вътрешно' })
    await updateInternal({ requestId: id, input: { engineerFee: '' }, actor: admin })
    expect(await load(id)).toMatchObject({ engineerFeeCents: null, partnerDiscountCents: 1000 })
  })
})

describe('search and filters', () => {
  const find = async (query: Record<string, string>) => (await listRequests(filtersSchema.parse(query))).rows.map((r) => r.id)
  it('finds a phone in any typed form', async () => {
    const r = await createRequest()
    const local = r.client.phone.slice(4)
    const spaced = `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`
    for (const q of [r.client.phone, `0${local}`, `0${spaced}`, `+359 ${spaced}`, `00359${local}`, `0${local.slice(0, 7)}`, local.slice(3), `0${local.slice(0, 3)}-${local.slice(3, 6)}/${local.slice(6)}`])
      expect(await find({ q }), q).toContain(r.id)
    expect(await find({ q: '0999999999' })).toEqual([])
  })
  it('finds by name, address and number, all words together, without wildcards', async () => {
    const r = await createRequest()
    await db.client.update({ where: { id: r.clientId }, data: { name: 'Пробна Измислена' } })
    await updateDetails({ requestId: r.id, input: { address: 'ул. Несъществуваща 77', district: 'Младост' }, actor: admin })
    for (const q of ['измислена', 'ПРОБНА', 'несъществуваща', 'пробна младост', r.number.toLowerCase()]) expect(await find({ q }), q).toEqual([r.id])
    expect(await find({ q: 'пробна люлин' })).toEqual([])
    expect(await find({ q: '%' })).toEqual([])
    expect(await find({ q: '_' })).toEqual([])
  })
  it('never selects internal money or notes for lists', async () => {
    const id = await priced()
    await updateInternal({ requestId: id, input: { engineerFee: '77,77', internalNote: 'тайна' }, actor: admin })
    const out = JSON.stringify(await listRequests(filtersSchema.parse({})))
    // The amount as a value: random phones and ids may hold the same digits.
    expect(out).not.toMatch(/:7777\b|тайна|engineerFee|partnerDiscount|internalNote/)
  })
})

describe('working lists', () => {
  it('puts requests where the work is', async () => {
    const now = new Date('2032-05-12T09:00:00Z')
    const engineer = await createUser('engineer')
    const make = async (data: object, visit?: string) => {
      const { id } = await createRequest()
      await db.request.update({ where: { id }, data })
      if (visit) {
        const startsAt = new Date(visit)
        const endsAt = new Date(startsAt.getTime() + 7200_000)
        await db.appointment.create({ data: { requestId: id, engineerId: engineer.id, createdById: admin.id, startsAt, endsAt, blockedUntil: endsAt } })
      }
      return id
    }
    const before = await requestCounts()
    const tomorrow = await make({ status: 'calling', callAt: new Date('2032-05-13T08:00:00Z') })
    const due = await make({ status: 'calling', callAt: new Date('2032-05-12T08:00:00Z') })
    const fresh = await make({})
    const second = await make({ status: 'scheduled' }, '2032-05-14T06:00:00Z')
    const first = await make({ status: 'scheduled' }, '2032-05-12T06:00:00Z')
    const sent = await make({ status: 'sent' })
    const ids = async (tab: string) => (await listRequests(filtersSchema.parse({ tab }), now)).rows.map((r) => r.id)
    const calls = await ids('call')
    expect(calls[0]).toBe(due)
    expect(calls.indexOf(fresh)).toBeLessThan(calls.indexOf(tomorrow))
    expect((await ids('visits')).filter((id) => [first, second].includes(id))).toEqual([first, second])
    expect((await ids('all')).slice(0, 3)).toEqual([sent, first, second])
    expect(await requestCounts()).toEqual({ call: before.call + 3, visits: before.visits + 2 })
    const last = await listRequests(filtersSchema.parse({ tab: 'all', page: '9999' }))
    expect(last.page).toBe(last.pages)
  })
  it('loads the call screen and answers null for unknown ids', async () => {
    const id = await priced()
    expect(await loadRequest(id)).toMatchObject({ id, price: { agreed: { grossCents: 18_000 } } })
    await db.messageLog.create({ data: { requestId: id, channel: 'sms', template: 'client.appointment_confirmed_sms', recipient: 'x', body: 'x' } })
    expect((await loadRequest(id))!.history.map((h) => h.title)).toContain('SMS: Клиент: потвърден час (чака изпращане)')
    expect(await loadRequest('nope')).toBeNull()
    expect(await loadRequest(randomUUID())).toBeNull()
  })
})
