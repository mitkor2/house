import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/server/db'
import { ERASED_NAME, eraseClient, exportClient, nightly } from '@/server/maintenance'
import { deliverMessage } from '@/server/messaging/deliver'
import { resendReport } from '@/server/report/deliver'
import { loadRequest } from '@/server/requests/detail'
import { updateDetails, updateInternal } from '@/server/requests/update'
import { reopenForCorrection } from '@/server/review'
import { setSetting } from '@/server/settings'
import { moneyStats, stats } from '@/server/stats'
import { createUser } from '../helpers/factory'
import { inspectionFor, reportFor, requestReady, sessionFor } from '../helpers/visits'

const files = vi.hoisted(() => ({ deleted: [] as string[], broken: false }))
vi.mock('@/server/storage', () => ({ storage: () => ({ delete: async (k: string) => { if (files.broken) throw new Error('store down'); files.deleted.push(k) }, deletePrefix: async (k: string) => { if (files.broken) throw new Error('store down'); files.deleted.push(k) } }) }))
beforeEach(() => { files.deleted.length = 0; files.broken = false })
afterAll(() => db.$disconnect())

/** A finished request with everything that can hold personal data. */
async function finished(o: { status?: 'closed' | 'sent' | 'cancelled' | 'in_review'; monthsAgo?: number; clientId?: string } = {}) {
  const e = await createUser('engineer')
  const r = await requestReady({ status: o.status ?? 'closed' })
  const at = new Date()
  at.setMonth(at.getMonth() - (o.monthsAgo ?? 0))
  const clientId = o.clientId ?? r.clientId
  await db.request.update({ where: { id: r.id }, data: { createdAt: at, clientId } })
  await db.requestEvent.create({ data: { requestId: r.id, toStatus: o.status ?? 'closed', note: 'Говорих с Тест Клиент', createdAt: at } })
  await db.callAttempt.create({ data: { requestId: r.id, actorId: e.id, outcome: 'talked', note: 'лично' } })
  const i = await inspectionFor(r.id, e.id)
  await db.answer.create({ data: { inspectionId: i.id, scope: 'general', questionKey: 'x', value: {}, lastOpId: randomUUID(), deviceId: 'd', answeredAt: at } })
  await db.photo.create({ data: { id: randomUUID(), inspectionId: i.id, scope: 'general', originalKey: `o/${i.id}`, reportKey: `r/${i.id}`, annotatedKey: `a/${i.id}`, width: 1, height: 1, sizeBytes: 1, sha256: 'x', takenAt: at } })
  const rep = await reportFor(i.id, e.id, 2)
  await db.reportLink.create({ data: { reportId: rep.report.id, kind: 'client', tokenHash: randomUUID() } })
  const queued = await db.messageLog.create({ data: { requestId: r.id, channel: 'email', template: 'client.report_ready', recipient: 'x@client.invalid', subject: 'Тест Клиент', body: 'Здравейте, Тест Клиент', dedupeKey: `report.ready:${rep.versions[1]!.id}:x:client` } })
  return { r, i, clientId, queued, ...rep }
}
async function expectErased(x: Awaited<ReturnType<typeof finished>>) {
  const dump = JSON.stringify(await db.request.findUniqueOrThrow({
    where: { id: x.r.id }, include: { client: true, property: true, events: true, calls: true, messages: true, inspection: { include: { answers: true, photos: true, report: { include: { versions: true, links: true } } } } },
  }))
  for (const s of ['Тест Клиент', x.r.client.phone, 'client.invalid', 'Измислена', 'СЕКРЕТ', 'Бележка на клиента', 'лично', x.r.trackTokenHash]) expect(dump).not.toContain(s)
  const i = await db.inspection.findUniqueOrThrow({ where: { id: x.i.id }, include: { answers: true, photos: true, report: { include: { versions: true, links: true } } } })
  expect([i.answers, i.photos, i.report!.versions, i.report!.links]).toEqual([[], [], [], []])
  for (const k of [`o/${x.i.id}`, `r/${x.i.id}`, `a/${x.i.id}`, `pdf/${x.i.id}-1.pdf`, `pdf/${x.i.id}-2.pdf`, `inspections/${x.i.id}/`, `reports/${x.report.id}/`]) expect(files.deleted).toContain(k)
}

describe('eraseClient', () => {
  it('removes everything personal, keeps the number, writes an audit entry without names', async () => {
    const admin = await sessionFor('admin')
    const x = await finished()
    await eraseClient(x.clientId, admin)
    await expectErased(x)
    const c = await db.client.findUniqueOrThrow({ where: { id: x.clientId } })
    expect(c).toMatchObject({ name: ERASED_NAME, email: null })
    expect((await db.request.findUniqueOrThrow({ where: { id: x.r.id } })).number).toBe(x.r.number)
    const log = await db.auditLog.findFirstOrThrow({ where: { action: 'privacy.erased', entityId: x.clientId } })
    expect(JSON.stringify(log.details)).not.toMatch(/Тест|\+359/)
    await deliverMessage(x.queued.id) // a job still in the queue sends nothing
    expect(await db.messageLog.findUnique({ where: { id: x.queued.id } })).toMatchObject({ status: 'failed', recipient: '' })
    await expect(eraseClient(x.clientId, admin)).rejects.toMatchObject({ code: 'already_erased' })
  })
  it('nothing personal can be written back afterwards', async () => {
    const admin = await sessionFor('admin')
    const x = await finished()
    await eraseClient(x.clientId, admin)
    const gone = { code: 'erased' }
    await expect(updateDetails({ requestId: x.r.id, input: { email: 'pak@client.invalid' }, actor: admin })).rejects.toMatchObject(gone)
    await expect(updateInternal({ requestId: x.r.id, input: { internalNote: 'Тест Клиент' }, actor: admin })).rejects.toMatchObject(gone)
    await expect(reopenForCorrection(admin, x.i.id, 'Поправка')).rejects.toMatchObject(gone)
    await db.report.update({ where: { id: x.report.id }, data: { sentAt: new Date() } })
    await expect(resendReport(x.report.id, admin.id)).rejects.toMatchObject(gone)
    expect(await loadRequest(x.r.id)).toMatchObject({ erased: true })
    await expectErased(x)
  })
  it('is refused for other roles and while a request is open', async () => {
    const x = await finished({ status: 'in_review' })
    await expect(eraseClient(x.clientId, await sessionFor('engineer', 'reviewer'))).rejects.toMatchObject({ status: 403 })
    await expect(eraseClient(x.clientId, await sessionFor('admin'))).rejects.toMatchObject({ code: 'open_requests' })
  })
  it('changes nothing when the file store is down, so it can be repeated', async () => {
    const admin = await sessionFor('admin')
    const x = await finished()
    files.broken = true
    await expect(eraseClient(x.clientId, admin)).rejects.toThrow()
    expect(await db.photo.count({ where: { inspectionId: x.i.id } })).toBe(1)
    files.broken = false
    await eraseClient(x.clientId, admin)
    await expectErased(x)
  })
  it('leaves report versions immutable outside an erasure', async () => {
    const x = await finished()
    await expect(db.reportVersion.delete({ where: { id: x.versions[0]!.id } })).rejects.toThrow()
  })
})
describe('retention', () => {
  it('does nothing without a term, then removes only what is past it', async () => {
    const [old, fresh, open, cancelled] = [await finished({ monthsAgo: 14 }), await finished({ monthsAgo: 10 }), await finished({ monthsAgo: 14, status: 'in_review' }), await finished({ monthsAgo: 14, status: 'cancelled' })]
    const oldOfActive = await finished({ monthsAgo: 14, clientId: fresh.clientId })
    await nightly()
    expect(files.deleted).toEqual([])
    await setSetting('retentionMonths', 12)
    try {
      await nightly()
      await expectErased(old)
      await expectErased(cancelled)
      for (const x of [fresh, open]) expect(await db.client.findUnique({ where: { id: x.clientId } })).toMatchObject({ name: 'Тест Клиент', anonymizedAt: null })
      expect(await db.photo.count({ where: { inspectionId: { in: [fresh.i.id, open.i.id] } } })).toBe(2)
      expect(await db.photo.count({ where: { inspectionId: oldOfActive.i.id } })).toBe(0)
      const deleted = files.deleted.length
      await nightly()
      expect(files.deleted).toHaveLength(deleted)
    } finally { await setSetting('retentionMonths', null) }
  })
  it('drops expired sessions and counters', async () => {
    const u = await createUser('engineer')
    const [past, future] = [new Date(Date.now() - 1000), new Date(Date.now() + 100_000)]
    for (const [t, expiresAt] of [['p', past], ['f', future]] as const) {
      await db.session.create({ data: { tokenHash: t, userId: u.id, expiresAt } })
      await db.rateLimit.create({ data: { key: t, count: 1, windowEndsAt: expiresAt } })
    }
    await nightly()
    expect((await db.session.findMany({ where: { userId: u.id } })).map((s) => s.tokenHash)).toEqual(['f'])
    expect((await db.rateLimit.findMany()).map((s) => s.key)).toEqual(['f'])
  })
})
describe('exportClient', () => {
  it('has the client data and no internal money, notes or storage paths', async () => {
    const x = await finished()
    const json = JSON.stringify(await exportClient(x.clientId))
    for (const s of ['Тест Клиент', x.r.number, 'Измислена', 'Бележка на клиента', '9332']) expect(json).toContain(s)
    expect(json).not.toMatch(/(?<![\w-])7777(?![\w-])|СЕКРЕТ|storageKey|secret\.jpg|Hash|лично|Говорих с|[Ff]ee|iscount|netCents/)
  })
})
describe('stats', () => {
  it('counts conversion and times per submitted request; money is admin only', async () => {
    const from = new Date('2019-01-01T00:00:00Z'), to = new Date('2019-02-01T00:00:00Z')
    const e = await createUser('engineer')
    const t = (h: number) => new Date(from.getTime() + h * 3600_000)
    for (const visited of [true, false]) {
      const r = await requestReady({ status: visited ? 'sent' : 'calling' })
      await db.request.update({ where: { id: r.id }, data: { createdAt: t(1), source: 'Гугъл', engineerFeeCents: visited ? 2000 : null } })
      await db.callAttempt.create({ data: { requestId: r.id, actorId: e.id, outcome: 'talked', createdAt: t(visited ? 2 : 4) } })
      if (visited) {
        for (const [toStatus, h] of [['scheduled', 3], ['in_progress', 10], ['sent', 34]] as const) await db.requestEvent.create({ data: { requestId: r.id, toStatus, createdAt: t(h) } })
        await inspectionFor(r.id, e.id)
      }
    }
    expect(await stats(from, to)).toMatchObject({ requests: 2, scheduled: 1, visits: 1, reports: 1, notCalled: 0, firstCall: { medianMin: 120, count: 2 }, toReport: { medianMin: 1440 }, sources: [{ label: 'Гугъл', requests: 2, visits: 1 }] })
    expect(await moneyStats(from, to, await sessionFor('admin'))).toMatchObject({ visits: 1, netCents: 7777, feeCents: 2000, discountCents: 7777, remainderCents: -2000 })
    await expect(moneyStats(from, to, await sessionFor('reviewer'))).rejects.toMatchObject({ status: 403 })
  })
})
