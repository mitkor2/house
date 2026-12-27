import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { createSession } from '@/server/auth/session'
import { db } from '@/server/db'
import { syncInspection } from '@/server/inspections/sync'
import { storage } from '@/server/storage'
import { POST } from '@/app/api/inspections/[id]/photos/route'
import { op, runningInspection } from '../helpers/sync-inspection'
import { call } from './bridge'

afterAll(() => db.$disconnect())
const get = (path: string, query: object = {}, headers: object = {}) => call('http', 'GET', path, query, headers, '') as Promise<{ status: number; headers: Record<string, string>; body: string }>

describe('pictures without sharp', () => {
  /** Corners in different colours, so that every turn and mirror image differs. */
  const corners = () => sharp({ create: { width: 400, height: 300, channels: 3, background: '#406080' } })
    .composite([{ input: { create: { width: 100, height: 80, channels: 3, background: '#ff0000' } }, left: 0, top: 0 }, { input: { create: { width: 100, height: 80, channels: 3, background: '#00ff00' } }, left: 300, top: 0 }]).png().toBuffer()
  it('turns every EXIF orientation upright like sharp', async () => {
    const i = await runningInspection()
    await createSession(i.engineer.id, true)
    const origin = new URL(process.env.APP_URL!).origin
    const base = await corners()
    for (let o = 1; o <= 8; o++) {
      const data = await sharp(base).withMetadata({ orientation: o }).jpeg({ quality: 95 }).toBuffer()
      const id = randomUUID()
      const form = new FormData()
      form.set('meta', JSON.stringify({ id, scope: 'general', questionKey: null, entryId: null, kind: 'photo', caption: null, annotations: [], takenAt: new Date().toISOString() }))
      form.set('file', new Blob([new Uint8Array(data)]), 'x.jpg')
      expect((await POST(new Request(`${origin}/x`, { method: 'POST', body: form, headers: { Origin: origin } }), { params: Promise.resolve({ id: i.inspection.id }) })).status).toBe(200)
      const row = await db.photo.findUniqueOrThrow({ where: { id } })
      const [got, want] = await Promise.all([sharp(await storage().get(row.reportKey)).raw().toBuffer({ resolveWithObject: true }), sharp(data).rotate().raw().toBuffer({ resolveWithObject: true })])
      expect([got.info.width, got.info.height], String(o)).toEqual([want.info.width, want.info.height])
      expect(got.data.reduce((n, x, k) => n + Math.abs(x - want.data[k]!), 0) / got.data.length, String(o)).toBeLessThan(3)
    }
  }, 60_000)
})

it('a signed link opens one file for a short time', async () => {
  const key = `inspections/${randomUUID()}/photos/a/report.jpg`
  await storage().put(key, Buffer.from('x'), 'image/jpeg')
  const query = async (o?: object) => Object.fromEntries(new URL(await storage().signedUrl(key, o), 'http://x').searchParams)
  const good = await query({ downloadName: 'Доклад 1.jpg' })
  const r = await get('/api/files', good)
  expect(r).toMatchObject({ status: 200, body: Buffer.from('x').toString('base64'), headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=240', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('Доклад 1.jpg')}` } })
  const late = String(Number(good.exp) + 999)
  for (const bad of [{}, { ...good, exp: late }, { ...good, name: '' }, { ...good, key: key.replace('a/', 'b/') }, { ...good, sig: '' }, { ...good, more: '1' }, await query({ ttlSec: -5 })]) expect((await get('/api/files', bad)).status).toBe(403)
  await storage().delete(key)
  expect((await get('/api/files', good)).status).toBe(404)
})

it('one operation sent eight times at once is applied once', async () => {
  const i = await runningInspection()
  const f = op({ t: 'finding.create', scope: 'general', questionKey: null, title: 'Теч', observed: 'Мокро', severity: 'red', photoIds: [] })
  const a = op({ t: 'answer', scope: 'general', questionKey: 'entry_ok', value: { t: 'check', v: 'yes' }, note: null, baseRev: 0, prevOpId: null })
  const answers = await Promise.all(Array.from({ length: 8 }, () => syncInspection(i.inspection.id, i.engineer, { deviceId: randomUUID(), ops: [f, a] })))
  for (const x of answers) expect(x.results).toEqual([{ id: f.id, status: 'applied' }, { id: a.id, status: 'applied', rev: 1 }])
  expect([await db.finding.count({ where: { inspectionId: i.inspection.id } }), await db.syncOp.count({ where: { inspectionId: i.inspection.id } })]).toEqual([1, 2])
})

it('the findings page gives the browser nothing it does not draw', async () => {
  const i = await runningInspection()
  await db.inspection.update({ where: { id: i.inspection.id }, data: { setupConfirmedAt: new Date() } })
  await createSession(i.engineer.id, true)
  const r = await get(`/engineer/inspections/${i.inspection.id}/findings`, {}, { 'x-hc-data': '1' })
  expect(r.status).toBe(200)
  const text = Buffer.from(r.body, 'base64').toString()
  const client = await db.request.findUniqueOrThrow({ where: { id: i.request.id }, include: { client: true } })
  for (const secret of [client.trackTokenHash, client.client.phone, client.client.name, 'Cents', 'internalNote', 'trackTokenHash']) expect(text).not.toContain(secret)
})
