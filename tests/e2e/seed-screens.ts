import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import type { PackageLevel, Prisma, RequestStatus } from '@/generated/prisma/client'
import { hashToken, trackToken } from '@/server/crypto'
import { db } from '@/server/db'
import { createReportLink } from '@/server/report/links'
import { renderReportPdf } from '@/server/report/pdf-job'
import { createReportVersion } from '@/server/report/version'
import { transition } from '@/server/workflow/transition'
import { seedReportInspection } from '../helpers/report-seed'

/**
 * Invented data in every state, with long names and many rows, for looking at the screens and for the axe run.
 * Prints the addresses as JSON. Run: npx tsx --conditions=react-server tests/e2e/seed-screens.ts
 */
const NAMES = ['Мария Измислена', 'Александър-Константин Христофоров-Първоизмисленски', 'Ян Ли', 'Пенка Примерова', 'Борислава Образцова-Николаева']
const PLACES = [['София', 'Лозенец', 'ул. Измислена 12, вх. Б, ет. 4, ап. 34'], ['София', 'Кръстова вада', 'бул. „Академик Примерен Дългоименов-Образцов“ 128-130, вх. Г, ет. 11, ап. 147'], ['Перник', null, null], ['София', 'Младост 1А', 'бл. 999, вх. 9'], ['с. Измислица, община Примерна', 'в.з. Примерна поляна', 'ул. Първа 1']] as const
const phone = () => `+35988${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
const day = DateTime.now().setZone('Europe/Sofia').startOf('day')
const user = (email: string) => db.user.findUniqueOrThrow({ where: { email } })
const [admin, first, second, reviewer] = await Promise.all(['admin', 'engineer', 'engineer2', 'reviewer'].map((n) => user(`${n}@demo.invalid`)))
const engineers = [first!, second!]
const packages = new Map((await db.package.findMany()).map((p) => [p.level, p]))
const partner = await db.partner.upsert({ where: { code: 'PRIMER-1' }, update: {}, create: { code: 'PRIMER-1', name: 'Агенция за недвижими имоти „Примерен дом с много дълго име“ ООД', kind: 'agency', contact: 'Измислен Човек, 0888 000 000', discountCents: 1550 } })
await db.partner.upsert({ where: { code: 'STAR' }, update: {}, create: { code: 'STAR', name: 'Стар партньор', kind: 'other', active: false } })

// New requests of earlier runs would push the rest out of the „Днес“ list.
await db.request.deleteMany({ where: { status: 'new', consentVersion: 'screens' } })

let n = 0
const stamp = Date.now().toString(36)
async function request(status: RequestStatus, over: Partial<Prisma.RequestUncheckedCreateInput> = {}, level: PackageLevel | null = 'detailed') {
  const i = n++, id = randomUUID(), [city, district, address] = PLACES[i % PLACES.length]!
  const priced = level === 'detailed'
  return db.request.create({ data: {
    id, number: `HC-${stamp}-${String(n).padStart(4, '0')}`, status, consentAt: new Date(), consentVersion: 'screens', trackTokenHash: hashToken(trackToken(id)),
    packageId: level && packages.get(level)!.id, ...(priced ? { netCents: 15_000, vatRateBp: 2000, grossCents: 18_000 } : {}),
    clientId: (await db.client.create({ data: { name: NAMES[i % NAMES.length]!, phone: phone(), email: i % 3 ? `klient-s-dalag-imeil-${stamp}-${i}@primeren-domein.invalid` : null } })).id,
    propertyId: (await db.property.create({ data: { type: i % 4 === 3 ? 'house' : 'apartment', city, district, address, areaDm2: i % 5 === 2 ? null : 6250 + i * 100, floor: i % 12, stage: i % 2 ? 'new' : 'old', construction: 'panel', roomsCount: 3, entranceBell: 'Измисленови, 34', listingUrl: 'https://example.invalid/obiava/1' } })).id,
    accessBy: 'broker', contactRole: i % 2 ? 'buyer' : 'credit_consultant', callTime: 'След 18:00', ...over,
  } })
}
const slots = [{ date: day.plus({ days: 2 }).toISODate(), part: 'morning' }, { date: day.plus({ days: 3 }).toISODate(), part: 'afternoon' }]
const visit = (requestId: string, engineerId: string, start: DateTime, status: 'active' | 'moved' = 'active') =>
  db.appointment.create({ data: { requestId, engineerId, createdById: admin!.id, startsAt: start.toJSDate(), endsAt: start.plus({ hours: 2 }).toJSDate(), blockedUntil: start.plus({ minutes: 165 }).toJSDate(), status } })

const fresh = await request('new', { preferredSlots: slots, signingDeadline: day.plus({ days: 5 }).setZone('utc', { keepLocalTime: true }).toJSDate(), clientNote: 'Моля, обърнете внимание на влагата в ъгъла на голямата спалня.\nЖилището е било давано под наем.', outOfRegion: false, partnerId: partner.id, partnerDiscountCents: 1550 })
await request('new', { asap: true, outOfRegion: true, duplicateOfId: fresh.id }, null)
for (let i = 0; i < 6; i++) await request('new', { asap: true }, i % 2 ? 'basic' : 'full')
const calling = await request('calling', { preferredSlots: slots, callAt: DateTime.now().minus({ hours: 2 }).toJSDate(), internalNote: 'Вътрешна бележка: да питаме за ключ от мазето.' })
await db.callAttempt.createMany({ data: [{ requestId: calling.id, actorId: admin!.id, outcome: 'call_later', callbackAt: new Date(), note: 'Беше зает' }, { requestId: calling.id, actorId: admin!.id, outcome: 'no_answer' }] })
const stuck = await request('no_answer', { noAnswerCount: 3, needsDecision: true, createdAt: DateTime.now().minus({ hours: 16 }).toJSDate() })
for (let i = 3; i > 0; i--) await db.callAttempt.create({ data: { requestId: stuck.id, actorId: admin!.id, outcome: 'no_answer', createdAt: DateTime.now().minus({ hours: i * 5 }).toJSDate() } })
await request('cancelled', { cancelReason: 'Клиентът се отказа от покупката на имота.' })
await request('closed')

const free = async (engineerId: string, start: DateTime) =>
  !(await db.appointment.count({ where: { engineerId, status: 'active', startsAt: { lt: start.plus({ minutes: 165 }).toJSDate() }, blockedUntil: { gt: start.toJSDate() } } }))
/** Visits are placed only where the engineer is still free, so the script can run again. */
async function scheduled(status: RequestStatus, engineerId: string, start: DateTime) {
  if (!(await free(engineerId, start))) return null
  const r = await request(status, { engineerFeeCents: 7777 })
  await visit(r.id, engineerId, start)
  return r
}
for (const [offset, hour, who] of [[0, 9, 0], [0, 12, 0], [0, 15, 1], [1, 10, 1], [2, 9, 0], [2, 13, 1], [3, 16, 0], [-2, 9, 1]] as const) await scheduled('scheduled', engineers[who]!.id, day.plus({ days: offset }).set({ hour }))
const moved = await db.request.findFirst({ where: { status: 'scheduled', appointments: { some: { status: 'active', startsAt: { gt: day.plus({ days: 1 }).toJSDate() } } } }, orderBy: { createdAt: 'desc' } })
if (moved) await visit(moved.id, first!.id, day.minus({ days: 1 }).set({ hour: 9 }), 'moved')

type Report = Awaited<ReturnType<typeof seedReportInspection>>
/** The example as this team's work; 25 findings when `many`. */
async function report(status: RequestStatus, many = false): Promise<Report> {
  const s = await seedReportInspection({ status, engineerId: first!.id, email: `poluchatel-${randomUUID().slice(0, 8)}@primeren-domein.invalid`, startedAt: day.minus({ days: 3 }).set({ hour: 9 }).toJSDate() })
  await db.inspection.update({ where: { id: s.inspectionId }, data: { reviewerId: status === 'submitted' ? null : reviewer!.id, returnNote: status === 'returned' ? 'Липсва снимка на парапета отвън.\nПроверете и мярката на вратата в коридора.' : null } })
  await db.client.update({ where: { id: s.request.clientId }, data: { name: NAMES[n++ % NAMES.length]! } })
  // Any free morning in the past, so repeated runs do not collide.
  let start = day.minus({ days: 400 }).set({ hour: 9 })
  while (!(await free(first!.id, start))) start = start.minus({ days: 1 })
  await visit(s.request.id, first!.id, start)
  if (many) for (let i = 0; i < 20; i++) await db.finding.create({ data: {
    inspectionId: s.inspectionId, dedupeKey: `manual:${randomUUID()}`, scope: s.example.input.rooms[i % 7]!.id, source: 'manual', severity: i % 4 ? 'yellow' : 'red', suggestedSeverity: 'yellow', severityReason: 'пример', sortOrder: 10 + i,
    title: i % 3 ? `Пукнатина над вратата ${i + 1}` : `Следи от стара влага и олющена боя в ъгъла до прозореца, по тавана и зад радиатора ${i + 1}`, observed: 'Видима е тънка пукнатина. Дължината ѝ е около 40 см.', recommendation: i === 19 ? null : 'Наблюдавайте я три месеца. Ако расте, потърсете конструктор.', specialist: 'Конструктор', due: i % 2 ? 'before_signing' : 'at_renovation',
  } })
  return s
}
const actor = { id: reviewer!.id, roles: ['reviewer' as const] }
const approve = (s: Report, reason: string | null = null) => db.$transaction(async (tx) => {
  await transition(tx, { requestId: s.request.id, to: 'approved', actor })
  return createReportVersion(tx, { inspectionId: s.inspectionId, approvedById: actor.id, reason })
})
await report('submitted')
const review = await report('in_review', true)
const returned = await report('returned')
const working = await report('in_progress', true)
const sent = await report('in_review')
await renderReportPdf((await approve(sent)).reportVersionId)
await db.$transaction((tx) => transition(tx, { requestId: sent.request.id, to: 'in_review', actor, note: 'Правописна грешка в препоръката' }))
await renderReportPdf((await approve(sent, 'Поправена грешка в препоръката за парапета')).reportVersionId)
const { id: reportId } = await db.report.findUniqueOrThrow({ where: { inspectionId: sent.inspectionId } })
const link = new URL((await createReportLink(db, { reportId, kind: 'client' })).url).pathname
const booked = await db.request.findFirstOrThrow({ where: { status: 'scheduled' }, orderBy: { createdAt: 'desc' } })

console.log(JSON.stringify({
  fresh: fresh.id, calling: calling.id, stuck: stuck.id, booked: booked.id, sentRequest: sent.request.id, client: fresh.clientId, partner: partner.id,
  review: review.inspectionId, returned: returned.inspectionId, working: working.inspectionId, sent: sent.inspectionId, report: link, track: `/z/${trackToken(booked.id)}`, trackSent: `/z/${trackToken(sent.request.id)}`,
}))
// The job queue keeps the process alive.
process.exit(0)
