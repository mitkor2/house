import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSession, type SessionUser } from '@/server/auth/session'
import { sha256 } from '@/server/crypto'
import { db } from '@/server/db'
import { env } from '@/server/env'
import { bootstrapInspection } from '@/server/inspections/bootstrap'
import { syncInspection } from '@/server/inspections/sync'
import { storage } from '@/server/storage'
import { createUser } from '../helpers/factory'
import { asSession, op, phonePhoto, room, runningInspection } from '../helpers/sync-inspection'

const jar = vi.hoisted(() => new Map<string, string>())
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }) }))
const { POST } = await import('@/app/api/inspections/[id]/photos/route')
const { GET } = await import('@/app/api/inspections/[id]/photos/[photoId]/route')
const sync = await import('@/app/api/inspections/[id]/sync/route')
const files = await import('@/app/api/files/route')

type Running = Awaited<ReturnType<typeof runningInspection>>
let i: Running
/** An admin counts only with a second factor. */
async function signIn(u: SessionUser) {
  await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: new Date() } })
  await createSession(u.id, true)
}
beforeEach(async () => { i = await runningInspection(); await signIn(i.engineer) })
afterAll(() => db.$disconnect())

const origin = () => new URL(env().APP_URL).origin
const meta = (over = {}) => ({ id: randomUUID(), scope: 'general', questionKey: null, entryId: null, kind: 'photo', caption: null, annotations: [], takenAt: new Date().toISOString(), ...over })
async function upload(m: object, data: Buffer | string, headers: Record<string, string> = { Origin: origin() }, user: SessionUser = i.engineer) {
  await signIn(user)
  const form = new FormData()
  form.set('meta', JSON.stringify(m))
  form.set('file', new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type: 'image/jpeg' }), 'x.jpg')
  const res = await POST(new Request(`${origin()}/api/inspections/x/photos`, { method: 'POST', body: form, headers }), { params: Promise.resolve({ id: i.inspection.id }) })
  return { status: res.status, body: (await res.json()) as { id?: string; code?: string } }
}
async function open(photoId: string, user: SessionUser, v = '') {
  await signIn(user)
  const res = await GET(new Request(`${origin()}/p?v=${v}`), { params: Promise.resolve({ id: i.inspection.id, photoId }) })
  if (res.status !== 302) return res.status
  return Buffer.from(await (await files.GET(new Request(new URL(res.headers.get('Location')!, origin())))).arrayBuffer())
}

describe('photo upload', () => {
  it('keeps the original and makes an upright report copy without location data', async () => {
    const data = await phonePhoto()
    expect((await sharp(data).metadata()).exif?.toString('latin1')).toContain('TestPhone')
    const m = meta({ caption: 'Входна врата' })
    expect(await upload(m, data)).toEqual({ status: 200, body: { id: m.id } })
    const row = await db.photo.findUniqueOrThrow({ where: { id: m.id } })
    expect(row).toMatchObject({ width: 200, height: 320, sha256: sha256(data), sizeBytes: data.length, caption: 'Входна врата', annotatedKey: null })
    expect((await storage().get(row.originalKey)).equals(data)).toBe(true)
    const report = await sharp(await storage().get(row.reportKey)).metadata()
    expect(report).toMatchObject({ format: 'jpeg', width: 200, height: 320 })
    expect([report.exif, report.xmp, report.iptc, report.orientation]).toEqual([undefined, undefined, undefined, undefined])
  })
  it('a new or removed drawing takes the points of the old one with it', async () => {
    const [first, second] = [meta({ kind: 'plan' }), meta({ kind: 'plan' })]
    await upload(first, await phonePhoto(1))
    const id = randomUUID()
    const place = () => db.finding.updateMany({ where: { id }, data: { planX: 0.25, planY: 0.5 } })
    const point = async () => (await db.finding.findUniqueOrThrow({ where: { id }, select: { planX: true } })).planX
    await db.finding.create({ data: { id, inspectionId: i.inspection.id, dedupeKey: `manual:${id}`, scope: 'general', source: 'manual', title: 'Т', observed: 'О', severity: 'yellow', suggestedSeverity: 'yellow' } })
    await place()
    await upload(meta(), await phonePhoto(2))
    expect(await point()).toBe(0.25)
    await upload(second, await phonePhoto(3))
    expect(await point()).toBeNull()
    await place()
    await syncInspection(i.inspection.id, i.engineer, { deviceId: randomUUID(), ops: [op({ t: 'photo.remove', photoId: second.id })] })
    expect((await db.inspection.findUniqueOrThrow({ where: { id: i.inspection.id } })).planPhotoId).toBe(first.id)
    expect(await point()).toBeNull()
  })
  it('stores a photo once when it is sent again or twice at once', async () => {
    const m = meta()
    const data = await phonePhoto()
    expect((await Promise.all([upload(m, data), upload(m, data)])).map((r) => r.status)).toEqual([200, 200])
    expect((await upload(m, data)).status).toBe(200)
    expect(await db.photo.count({ where: { inspectionId: i.inspection.id } })).toBe(1)
    expect((await upload(m, await phonePhoto(5))).status).toBe(422)
    const second = i
    i = await runningInspection()
    expect((await upload(m, data)).status).toBe(422)
    expect(await db.photo.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ inspectionId: second.inspection.id })
  })
  it('refuses everything that is not a sound JPEG, PNG or WebP, by content', async () => {
    const jpeg = await phonePhoto()
    const gif = await sharp(jpeg).gif().toBuffer()
    const huge = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#fff' } }).png().toBuffer()
    const bad = ['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', '<?php echo 1; ?>', '', gif, jpeg.subarray(0, jpeg.length / 2), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 65)]), huge]
    for (const data of bad) expect(await upload(meta(), data)).toMatchObject({ status: 415, body: { code: 'bad_image' } })
    expect((await upload(meta(), Buffer.alloc(15_100_000, 1))).status).toBe(413)
    expect(await db.photo.count({ where: { inspectionId: i.inspection.id } })).toBe(0)
    for (const type of ['png', 'webp'] as const) expect((await upload(meta(), await sharp(jpeg).toFormat(type).toBuffer())).status).toBe(200)
  })
  it('checks origin, owner, scope, question and state', async () => {
    const data = await phonePhoto()
    expect((await upload(meta(), data, {})).status).toBe(403)
    expect((await upload(meta(), data, { Origin: 'https://evil.invalid' })).status).toBe(403)
    await signIn(i.engineer)
    const forged = await sync.POST(new Request(origin(), { method: 'POST', body: '{}', headers: { Origin: 'https://evil.invalid' } }), { params: Promise.resolve({ id: i.inspection.id }) })
    expect(forged.status).toBe(403)
    const big = await sync.POST(new Request(origin(), { method: 'POST', body: 'x'.repeat(2_000_001), headers: { Origin: origin() } }), { params: Promise.resolve({ id: i.inspection.id }) })
    expect(big.status).toBe(413)
    expect((await upload(meta(), data, undefined, asSession(await createUser('engineer'), 'engineer'))).status).toBe(404)
    expect((await upload(meta(), data, undefined, asSession(await createUser('admin'), 'admin'))).status).toBe(404)
    expect(await upload(meta({ scope: randomUUID() }), data)).toMatchObject({ status: 409, body: { code: 'retry' } })
    expect((await upload(meta({ questionKey: 'nope' }), data)).status).toBe(422)
    expect((await upload(meta({ id: '../../x' }), data)).status).toBe(422)
    await db.request.update({ where: { id: i.request.id }, data: { status: 'submitted' } })
    expect(await upload(meta(), data)).toMatchObject({ status: 409, body: { code: 'locked' } })
  })
  it('draws marks on a copy, edits and removes softly, and serves only those who may look', async () => {
    const m = meta({ annotations: [{ type: 'circle', x1: 0.25, y1: 0.25, x2: 0.75, y2: 0.75 }], kind: 'plan' })
    await upload(m, await phonePhoto())
    expect(await db.inspection.findUniqueOrThrow({ where: { id: i.inspection.id } })).toMatchObject({ planPhotoId: m.id })
    const clean = (await open(m.id, i.engineer, 'report')) as Buffer
    const marked = (await open(m.id, i.engineer)) as Buffer
    const pixel = async (b: Buffer, x: number, y: number) => [...(await sharp(b).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())]
    // The left edge of the ellipse is red on the marked copy only.
    expect((await pixel(marked, 50, 160))[0]).toBeGreaterThan((await pixel(clean, 50, 160))[0]! + 80)

    const send = (...ops: ReturnType<typeof op>[]) => syncInspection(i.inspection.id, i.engineer, { deviceId: randomUUID(), ops })
    expect((await send(op({ t: 'photo.update', photoId: m.id, caption: 'План', annotations: [] }))).results[0]!.status).toBe('applied')
    expect(await db.photo.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ caption: 'План', annotatedKey: null, annotations: [] })
    await send(op({ t: 'photo.update', photoId: m.id, annotations: [{ type: 'arrow', x1: 0, y1: 0, x2: 1, y2: 1 }] }))
    expect(await db.photo.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ caption: 'План', annotatedKey: expect.stringContaining('annotated-') })
    expect((await send(op({ t: 'photo.update', photoId: randomUUID(), caption: 'x' }))).results[0]!.status).toBe('retry')

    const [reviewer, admin] = [asSession(await createUser('reviewer'), 'reviewer'), asSession(await createUser('admin'), 'admin')]
    expect(await open(m.id, admin)).toBeInstanceOf(Buffer)
    // A reviewer has nothing to do here before the inspection is handed in.
    expect(await open(m.id, reviewer)).toBe(404)
    await db.request.update({ where: { id: i.request.id }, data: { status: 'submitted' } })
    expect(await open(m.id, reviewer)).toBeInstanceOf(Buffer)
    await db.request.update({ where: { id: i.request.id }, data: { status: 'in_progress' } })
    expect(await open(m.id, asSession(await createUser('engineer'), 'engineer'))).toBe(404)

    await send(op({ t: 'photo.remove', photoId: m.id }))
    expect(await open(m.id, i.engineer)).toBe(404)
    const row = await db.photo.findUniqueOrThrow({ where: { id: m.id } })
    expect(row.deletedAt).not.toBeNull()
    expect((await storage().get(row.originalKey)).length).toBeGreaterThan(0)
    expect(await db.inspection.findUniqueOrThrow({ where: { id: i.inspection.id } })).toMatchObject({ planPhotoId: null })
    expect((await bootstrapInspection(i.inspection.id, i.engineer)).photos).toEqual([])
  })
  it('never changes a stored picture: a replayed operation cannot redraw what a report already prints', async () => {
    const m = meta()
    await upload(m, await phonePhoto())
    const mark = (x1: number, id?: string) => op({ t: 'photo.update', photoId: m.id, annotations: [{ type: 'arrow', x1, y1: 0, x2: 1, y2: 1 }] }, id)
    const send = (o: ReturnType<typeof op>) => syncInspection(i.inspection.id, i.engineer, { deviceId: randomUUID(), ops: [o] })
    const first = mark(0)
    await send(first)
    const { annotatedKey } = await db.photo.findUniqueOrThrow({ where: { id: m.id } })
    const printed = sha256(await storage().get(annotatedKey!))
    await db.request.update({ where: { id: i.request.id }, data: { status: 'approved' } })
    await send(mark(0.9, first.id))
    await send(mark(0.8))
    expect(sha256(await storage().get(annotatedKey!))).toBe(printed)
    expect(await db.photo.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ annotatedKey })
  })
  it('drops characters the database cannot store instead of blocking the device', async () => {
    await signIn(i.engineer)
    const r = room('bedroom', 'Спал\u0000ня \ud800')
    const res = await sync.POST(new Request(origin(), { method: 'POST', body: JSON.stringify({ deviceId: randomUUID(), ops: [op({ t: 'room.add', room: r })] }), headers: { Origin: origin() } }), { params: Promise.resolve({ id: i.inspection.id }) })
    expect(((await res.json()) as { results: { status: string }[] }).results[0]!.status).toBe('applied')
    expect((await db.inspectionRoom.findUniqueOrThrow({ where: { id: r.id } })).name).toBe('Спалня \ufffd')
  })
  it('accepts a photo of a question in its room', async () => {
    const r = room()
    await syncInspection(i.inspection.id, i.engineer, { deviceId: randomUUID(), ops: [op({ t: 'room.add', room: r })] })
    expect((await upload(meta({ scope: r.id, questionKey: 'walls' }), await phonePhoto())).status).toBe(200)
  })
})
