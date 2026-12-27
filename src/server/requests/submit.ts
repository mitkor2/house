import 'server-only'
import { randomUUID } from 'node:crypto'
import { normalizePhone } from '@/domain/phone'
import { BY_PHONE, callRequestSchema, CONSENT_VERSION, siteRequestSchema } from '@/domain/request-form'
import { sofiaToday } from '@/domain/time'
import { audit } from '../audit'
import { hashToken, trackToken } from '../crypto'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { log } from '../log'
import { flushMessages, notify } from '../messaging/notify'
import { enforce } from '../rate-limit'
import { assertAdmin, type Actor } from './access'

/** Shown to the person who submitted. Nothing internal. */
export type Submitted = { number: string; trackPath: string }
const DAY_MS = 24 * 3600_000
const LEVELS = ['basic', 'detailed', 'full'] as const

/** Gap-free yearly number. The row lock makes parallel submissions wait for each other. */
export async function nextRequestNumber(tx: Tx, now = new Date()): Promise<string> {
  const year = Number(sofiaToday(now).slice(0, 4))
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO number_sequences (year, last) VALUES (${year}, 1)
    ON CONFLICT (year) DO UPDATE SET last = number_sequences.last + 1 RETURNING last`
  return `HC-${year}-${String(row!.last).padStart(4, '0')}`
}

type Contact = { name: string; phone: string; note: string }
type Origin = { source: string; consentVersion: string; actorId?: string; packageId?: string; partner?: { id: string; discountCents: number | null } | null; notes?: string[] }

/** One new request with a client and an empty property: the rest is filled in during the call. */
async function createRequest(tx: Tx, c: Contact, o: Origin) {
  const id = randomUUID()
  const token = trackToken(id)
  // Locks the client row, so two parallel submissions from one phone see each other below.
  const [client] = await tx.$queryRaw<{ id: string; name: string }[]>`
    INSERT INTO clients (id, name, phone) VALUES (${randomUUID()}::uuid, ${c.name}, ${c.phone})
    ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone RETURNING id, name`
  const notes = [...(o.notes ?? [])]
  // Anyone can type a known phone; the stored name stays.
  if (client!.name !== c.name) notes.unshift(`В заявката е посочено друго име: ${c.name}`)
  const original = await tx.request.findFirst({ where: { clientId: client!.id, createdAt: { gte: new Date(Date.now() - DAY_MS) } }, orderBy: { createdAt: 'asc' }, select: { id: true } })
  const number = await nextRequestNumber(tx)
  await tx.request.create({
    data: {
      id, number,
      client: { connect: { id: client!.id } },
      property: { create: { city: '' } },
      package: o.packageId ? { connect: { id: o.packageId } } : undefined,
      partner: o.partner ? { connect: { id: o.partner.id } } : undefined,
      partnerDiscountCents: o.partner?.discountCents,
      clientNote: c.note || null, internalNote: notes.join('\n') || null,
      consentAt: new Date(), consentVersion: o.consentVersion, source: o.source,
      duplicateOf: original ? { connect: { id: original.id } } : undefined,
      trackTokenHash: hashToken(token),
      events: { create: { toStatus: 'new', actorId: o.actorId } },
    },
    select: { id: true },
  })
  return { id, number, token }
}

/** „Оставете телефон“ on the public site. */
export async function submitRequest(raw: unknown): Promise<Submitted> {
  const d = siteRequestSchema.parse(raw)
  // Say so openly: if a browser filled the hidden field for a real person, they must not leave with a false number.
  if (d.extra) throw new AppError(422, 'Заявката не беше приета. Моля, обадете ни се по телефона.', 'rejected')
  const phone = normalizePhone(d.phone)!
  await enforce('request-phone', phone, 5, 86_400)
  const { id, number, token, messageIds } = await db.$transaction(async (tx) => {
    // A package that is no longer offered must not stop anybody from leaving a phone.
    const pkg = d.package ? await tx.package.findFirst({ where: { level: { in: LEVELS.filter((l) => l === d.package) }, active: true }, select: { id: true } }) : null
    const partner = d.ref ? await tx.partner.findFirst({ where: { code: { in: [d.ref, d.ref.toUpperCase(), d.ref.toLowerCase()] }, active: true }, select: { id: true, discountCents: true } }) : null
    const r = await createRequest(tx, { ...d, phone }, {
      source: partner ? 'partner' : 'site', consentVersion: CONSENT_VERSION, packageId: pkg?.id, partner,
      notes: d.ref && !partner ? [`Непознат или спрян код на партньор: ${d.ref}`] : [],
    })
    return { ...r, messageIds: await notify(tx, { type: 'request.received', requestId: r.id }) }
  })
  // The request is saved. A sleeping queue must not look like a failure; queued rows are picked up later.
  await flushMessages(messageIds).catch((e) => log.error({ err: e, requestId: id }, 'enqueue after submission failed'))
  return { number, trackPath: `/z/${token}` }
}

/** Written down by an admin during a phone call. Nobody is notified: the client is on the line. */
export async function addCallRequest(a: { input: unknown; actor: Actor }): Promise<{ id: string }> {
  assertAdmin(a.actor)
  const d = callRequestSchema.parse(a.input)
  return db.$transaction(async (tx) => {
    const { id } = await createRequest(tx, { ...d, phone: normalizePhone(d.phone)! }, { source: 'phone', consentVersion: BY_PHONE, actorId: a.actor.id })
    await audit({ actorId: a.actor.id, action: 'request.added', entity: 'request', entityId: id }, tx)
    return { id }
  })
}
