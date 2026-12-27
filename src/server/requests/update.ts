import 'server-only'
import { z } from 'zod'
import { priceFromGross, quote, type Price } from '@/domain/pricing'
import { BEFORE_APPROVAL, BEFORE_VISIT } from '@/domain/requests'
import { inRegion } from '@/domain/request-form'
import { parseArea, parseScaled } from '@/domain/units'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError } from '../errors'
import { refreshUnstarted } from '../inspections/visits'
import { getSetting } from '../settings'
import { assertAdmin, lockRequest, type Actor } from './access'

const text = (max: number) => z.string().trim().max(max, `Най-много ${max} знака.`).transform((s) => s || null)
const yesNo = z.boolean().nullable()

/** Only the fields that changed are sent, so two people filling the list do not overwrite each other. */
export const detailsSchema = z.strictObject({
  type: z.enum(['apartment', 'house']),
  city: z.string().trim().min(1, 'Напишете населено място.').max(100, 'Най-много 100 знака.'),
  district: text(100),
  address: text(300),
  area: z.string().transform((s, ctx) => {
    if (!s.trim()) return null
    const v = parseArea(s)
    if (v !== null && v >= 100 && v <= 1_000_000) return v
    ctx.addIssue({ code: 'custom', message: 'Напишете площта в кв.м, например 62,5.' })
    return z.NEVER
  }),
  floor: z.string().transform((s, ctx) => {
    if (!s.trim()) return null
    const v = Number(s.trim())
    if (/^-?\d{1,2}$/.test(s.trim()) && v >= -5) return v
    ctx.addIssue({ code: 'custom', message: 'Напишете етажа с число. Партер е 0.' })
    return z.NEVER
  }),
  entranceBell: text(200),
  accessPerson: text(200),
  parkingNote: text(300),
  hasGas: yesNo,
  hasTerrace: yesNo,
  terraceEnclosed: yesNo,
  basementAccess: yesNo,
  roofAccess: yesNo,
  hasPlan: yesNo,
  accessBy: z.enum(['client', 'broker', 'owner']).nullable(),
  packageId: z.uuid().nullable(),
  email: z.union([z.literal('').transform(() => null), z.string().trim().max(200).pipe(z.email('Проверете имейла.'))]),
}).partial()
export type DetailsInput = z.input<typeof detailsSchema>

/**
 * Saves details confirmed on the phone. The first price is filled in by itself as soon as it can be calculated;
 * a price already in the request is never touched here: see applyPrice().
 */
export async function updateDetails(a: { requestId: string; input: DetailsInput; actor: Actor }) {
  assertAdmin(a.actor)
  const { area, packageId, accessBy, email, ...property } = detailsSchema.parse(a.input)
  const changed = Object.keys(a.input)
  if (!changed.length) return
  await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    const r = await tx.request.findUniqueOrThrow({ where: { id: a.requestId }, select: { status: true, clientId: true, propertyId: true, packageId: true, property: { select: { type: true } } } })
    if (r.status === 'cancelled') throw new AppError(409, 'Заявката е отказана и не се променя.', 'not_allowed')
    if (packageId !== undefined) {
      if (!BEFORE_VISIT.includes(r.status)) throw new AppError(409, 'Огледът е започнал и пакетът не се сменя.', 'not_allowed')
      if (packageId && !(await tx.package.findFirst({ where: { id: packageId, active: true }, select: { id: true } })))
        throw new AppError(422, 'Изберете пакет от списъка.')
    }
    await tx.property.update({ where: { id: r.propertyId }, data: { ...property, ...(area !== undefined && { areaDm2: area }) }, select: { id: true } })
    // A price agreed by phone holds for the package and property it was agreed for; after a change the admin confirms it again.
    const reopened = (packageId !== undefined && packageId !== r.packageId) || (property.type !== undefined && property.type !== r.property.type)
    // Touching the request keeps updatedAt true for changes in the property and the client.
    await tx.request.update({
      where: { id: a.requestId }, select: { id: true },
      data: { packageId, accessBy, ...(reopened && { priceManual: false }), ...(property.city && { outOfRegion: !inRegion(property.city, await getSetting('regions', tx)) }), updatedAt: new Date() },
    })
    if (packageId || property.type || area) {
      const { agreed, current, canApply } = await priceState(a.requestId, tx)
      if (!agreed && current && canApply) await savePrice(tx, a, null, current)
    }
    await refreshUnstarted(tx, a.requestId)
    if (email !== undefined) await tx.client.update({ where: { id: r.clientId }, data: { email }, select: { id: true } })
    await audit({ actorId: a.actor.id, action: 'request.details', entity: 'request', entityId: a.requestId, details: { fields: changed } }, tx)
  })
}

const euro = z.string().max(20).transform((s, ctx) => {
  if (!s.trim()) return null
  const v = parseScaled(s.replace('€', ''), 2)
  if (v !== null && v <= 10_000_000) return v
  ctx.addIssue({ code: 'custom', message: 'Напишете сума в евро, например 45,50.' })
  return z.NEVER
})
export const internalSchema = z.strictObject({ internalNote: text(4000), engineerFee: euro, partnerDiscount: euro }).partial()
export type InternalInput = z.input<typeof internalSchema>

/** INTERNAL note and money. Admin only, never shown to other roles or the client. */
export async function updateInternal(a: { requestId: string; input: InternalInput; actor: Actor }) {
  assertAdmin(a.actor)
  const v = internalSchema.parse(a.input)
  const changed = Object.keys(a.input)
  if (!changed.length) return
  await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    await tx.request.update({
      where: { id: a.requestId },
      data: { internalNote: v.internalNote, engineerFeeCents: v.engineerFee, partnerDiscountCents: v.partnerDiscount },
      select: { id: true },
    })
    await audit({ actorId: a.actor.id, action: 'request.internal', entity: 'request', entityId: a.requestId, details: { fields: changed } }, tx)
  })
}

export type PriceState = {
  /** Frozen at submission or last applied; null = „По запитване“. */
  agreed: Price | null
  /** What today's rules give for the details as they are now; null = no rule or not enough details. */
  current: Price | null
  /** Why `current` is null, when details are missing. */
  missing: 'package' | 'type' | 'area' | null
  /** `agreed` was set by hand and still holds for the chosen package. */
  manual: boolean
  /** No rule covers the chosen package: the admin may enter the price agreed with the client. */
  canSetManual: boolean
  /** The two differ and the admin may apply `current`. */
  canApply: boolean
}
export async function priceState(requestId: string, tx: Tx = db): Promise<PriceState> {
  const r = await tx.request.findUniqueOrThrow({
    where: { id: requestId },
    select: {
      status: true, priceManual: true, netCents: true, vatRateBp: true, grossCents: true,
      inspection: { select: { report: { select: { _count: { select: { versions: true } } } } } },
      property: { select: { type: true, areaDm2: true } },
      package: { select: { priceRules: { select: { propertyType: true, areaOverDm2: true, areaUpToDm2: true, netCents: true } } } },
    },
  })
  const agreed = r.netCents !== null && r.vatRateBp !== null && r.grossCents !== null ? { netCents: r.netCents, vatRateBp: r.vatRateBp, grossCents: r.grossCents } : null
  const { type, areaDm2 } = r.property
  const priced = r.package?.priceRules.some((x) => x.propertyType === type)
  const missing = !r.package ? 'package' : !type ? 'type' : priced && areaDm2 === null ? 'area' : null
  const current = r.package && type && areaDm2 !== null
    ? quote(r.package.priceRules, type, areaDm2, await getSetting('vatRateBp', tx))
    : null
  const differs = agreed?.netCents !== current?.netCents || agreed?.vatRateBp !== current?.vatRateBp || agreed?.grossCents !== current?.grossCents
  // A correction goes back to „На проверка“, but the client already holds a report at the agreed price (D44).
  const open = !missing && BEFORE_APPROVAL.includes(r.status) && !r.inspection?.report?._count.versions
  const manual = r.priceManual && agreed !== null
  return { agreed, current, missing, manual, canSetManual: open && !current, canApply: open && differs && !(manual && !current) }
}

async function savePrice(tx: Tx, a: { requestId: string; actor: Actor }, from: Price | null, to: Price | null) {
  await tx.request.update({
    where: { id: a.requestId },
    data: { netCents: to?.netCents ?? null, vatRateBp: to?.vatRateBp ?? null, grossCents: to?.grossCents ?? null, priceManual: false },
    select: { id: true },
  })
  await audit({
    actorId: a.actor.id, action: 'request.price_applied', entity: 'request', entityId: a.requestId,
    details: { fromGrossCents: from?.grossCents ?? null, toGrossCents: to?.grossCents ?? null },
  }, tx)
}
/** The admin explicitly replaces the frozen price. `expectedGrossCents` is what the screen showed. */
export async function applyPrice(a: { requestId: string; expectedGrossCents: number | null; actor: Actor }) {
  assertAdmin(a.actor)
  await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    const { agreed, current, canApply } = await priceState(a.requestId, tx)
    if ((current?.grossCents ?? null) !== a.expectedGrossCents) throw new AppError(409, 'Цената се промени, докато я гледахте. Проверете я отново.', 'price_changed')
    if (!canApply) throw new AppError(409, 'Няма нова цена за прилагане.', 'not_allowed')
    await savePrice(tx, a, agreed, current)
  })
}

const manualPrice = z.string().max(20).transform((s, ctx) => {
  const v = parseScaled(s.replace('€', ''), 2)
  if (v !== null && v > 0 && v <= 10_000_000) return v
  ctx.addIssue({ code: 'custom', message: 'Напишете цена в евро, например 250 или 250,50.' })
  return z.NEVER
})
/** The price agreed by phone, VAT included, for a package without a price rule. `expectedGrossCents` is what the screen showed. */
export async function setManualPrice(a: { requestId: string; price: string; expectedGrossCents: number | null; actor: Actor }) {
  assertAdmin(a.actor)
  const grossCents = z.object({ price: manualPrice }).parse({ price: a.price }).price
  await db.$transaction(async (tx) => {
    await lockRequest(tx, a.requestId)
    const { agreed, canSetManual } = await priceState(a.requestId, tx)
    if ((agreed?.grossCents ?? null) !== a.expectedGrossCents) throw new AppError(409, 'Цената се промени, докато я гледахте. Проверете я отново.', 'price_changed')
    if (!canSetManual) throw new AppError(409, 'Цената на тази заявка не се въвежда ръчно.', 'not_allowed')
    const price = priceFromGross(grossCents, await getSetting('vatRateBp', tx))
    await tx.request.update({ where: { id: a.requestId }, data: { ...price, priceManual: true }, select: { id: true } })
    await audit({
      actorId: a.actor.id, action: 'request.price_agreed', entity: 'request', entityId: a.requestId,
      details: { fromGrossCents: agreed?.grossCents ?? null, toGrossCents: grossCents },
    }, tx)
  })
}
