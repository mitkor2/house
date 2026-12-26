import 'server-only'
import { randomUUID } from 'node:crypto'
import { normalizePhone } from '@/domain/phone'
import { quote } from '@/domain/pricing'
import { addressKey, CONSENT_VERSION, inRegion, submissionSchema } from '@/domain/request-form'
import { sofiaToday } from '@/domain/time'
import { parseArea } from '@/domain/units'
import { hashToken, trackToken } from '../crypto'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { log } from '../log'
import { flushMessages, notify } from '../messaging/notify'
import { enforce } from '../rate-limit'
import { getSetting } from '../settings'

/** Shown to the person who submitted. Nothing internal. */
export type Submitted = { number: string; trackPath: string; grossCents: number | null }
const DAY_MS = 24 * 3600_000

/** Gap-free yearly number. The row lock makes parallel submissions wait for each other. */
export async function nextRequestNumber(tx: Tx, now = new Date()): Promise<string> {
  const year = Number(sofiaToday(now).slice(0, 4))
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO number_sequences (year, last) VALUES (${year}, 1)
    ON CONFLICT (year) DO UPDATE SET last = number_sequences.last + 1 RETURNING last`
  return `HC-${year}-${String(row!.last).padStart(4, '0')}`
}

export async function submitRequest(raw: unknown): Promise<Submitted> {
  const [workingHours, regions, vatRateBp] = await Promise.all([getSetting('workingHours'), getSetting('regions'), getSetting('vatRateBp')])
  const d = submissionSchema({ today: sofiaToday(), workingDays: workingHours.days }).parse(raw)
  // Say so openly: if a browser filled the hidden field for a real person, they must not leave with a false number.
  if (d.extra) throw new AppError(422, 'Заявката не беше приета. Моля, обадете ни се по телефона.', 'rejected')
  const phone = normalizePhone(d.phone)!
  await enforce('request-phone', phone, 5, 86_400)
  // The confirmation goes to whatever address was typed: it must not become a way to flood a stranger.
  if (d.email) await enforce('request-email', d.email.toLowerCase(), 5, 86_400)

  const areaDm2 = parseArea(d.area)!
  const propertyType = d.propertyType as 'apartment' | 'house'
  const email = d.email.toLowerCase() || null
  const id = randomUUID()
  const token = trackToken(id)

  const { number, grossCents, messageIds } = await db.$transaction(async (tx) => {
    // Locks the client row, so two parallel submissions from one phone see each other below.
    const [client] = await tx.$queryRaw<{ id: string; name: string; email: string | null }[]>`
      INSERT INTO clients (id, name, phone, email) VALUES (${randomUUID()}::uuid, ${d.name}, ${phone}, ${email})
      ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone RETURNING id, name, email`
    const notes: string[] = []
    // Anyone can type a known phone; the stored contact stays until a person of the team confirms the change.
    if (client!.name !== d.name) notes.push(`В заявката е посочено друго име: ${d.name}`)
    if (email && client!.email !== email) notes.push(`В заявката е посочен друг имейл: ${email}`)

    const pkg = d.package === 'unsure' ? null : await tx.package.findFirst({ where: { level: d.package as 'basic', active: true }, select: { id: true, priceRules: true } })
    if (d.package !== 'unsure' && !pkg) throw new AppError(422, 'Този пакет вече не се предлага. Изберете друг.', 'package_gone')
    const price = pkg ? quote(pkg.priceRules, propertyType, areaDm2, vatRateBp) : null

    const partner = d.ref ? await tx.partner.findFirst({ where: { code: { in: [d.ref, d.ref.toUpperCase(), d.ref.toLowerCase()] }, active: true }, select: { id: true, discountCents: true } }) : null
    if (d.ref && !partner) notes.push(`Непознат или спрян код на партньор: ${d.ref}`)

    const recent = await tx.request.findMany({
      where: { clientId: client!.id, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, property: { select: { city: true, district: true, address: true } } },
    })
    const here = addressKey(d)
    const original = recent.find((r) => addressKey(r.property) === here)

    const number = await nextRequestNumber(tx)
    await tx.request.create({
      data: {
        id, number,
        client: { connect: { id: client!.id } },
        property: {
          create: {
            type: propertyType, city: d.city, district: d.district || null, address: d.address || null, areaDm2,
            floor: propertyType === 'apartment' ? Number(d.floor) : null, stage: d.stage as 'old', construction: d.construction,
            roomsCount: Number(d.rooms), listingUrl: d.listingUrl || null,
          },
        },
        package: pkg ? { connect: { id: pkg.id } } : undefined,
        partner: partner ? { connect: { id: partner.id } } : undefined,
        netCents: price?.netCents, vatRateBp: price?.vatRateBp, grossCents: price?.grossCents,
        partnerDiscountCents: partner?.discountCents,
        preferredSlots: d.asap ? [] : d.slots, asap: d.asap,
        signingDeadline: d.signingDeadline ? new Date(`${d.signingDeadline}T00:00:00Z`) : null,
        accessBy: d.accessBy, callTime: d.callTime || null, contactRole: d.contactRole, clientNote: d.note || null,
        internalNote: notes.join('\n') || null,
        consentAt: new Date(), consentVersion: CONSENT_VERSION,
        outOfRegion: !inRegion(d.city, regions),
        duplicateOf: original ? { connect: { id: original.id } } : undefined,
        source: partner ? 'partner' : 'site',
        trackTokenHash: hashToken(token),
        events: { create: { toStatus: 'new' } },
      },
      select: { id: true },
    })
    return { number, grossCents: price?.grossCents ?? null, messageIds: await notify(tx, { type: 'request.received', requestId: id }) }
  })
  // The request is saved. A sleeping queue must not look like a failure; queued rows are picked up later.
  await flushMessages(messageIds).catch((e) => log.error({ err: e, requestId: id }, 'enqueue after submission failed'))
  return { number, trackPath: `/z/${token}`, grossCents }
}
