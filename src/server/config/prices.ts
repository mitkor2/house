import 'server-only'
import { z } from 'zod'
import { audit } from '../audit'
import { db } from '../db'
import { AppError, notFound } from '../errors'
import { changedFields, publicText } from './common'

export const packageSchema = z.object({
  name: publicText(60, 2), audience: publicText(200, 2), durationLabel: publicText(60, 2),
  durationMin: z.number().int().min(15, 'Най-малко 15 минути.').max(600, 'Най-много 600 минути.'),
  includes: z.array(publicText(120)).max(12, 'Най-много 12 реда.'),
  featured: z.boolean(), active: z.boolean(),
})
export async function savePackage(actorId: string, id: string, raw: z.input<typeof packageSchema>) {
  const data = packageSchema.parse(raw)
  await db.$transaction(async (tx) => {
    const before = await tx.package.findUnique({ where: { id }, select: { name: true, audience: true, durationLabel: true, durationMin: true, includes: true, featured: true, active: true } })
    if (!before) throw notFound()
    // One main package at a time.
    if (data.featured) await tx.package.updateMany({ where: { id: { not: id }, featured: true }, data: { featured: false } })
    await tx.package.update({ where: { id }, data })
    await audit({ actorId, action: 'package.update', entity: 'package', entityId: id, details: { fields: changedFields(before, data) } }, tx)
  })
}

const rule = z.object({
  propertyType: z.enum(['apartment', 'house']),
  areaOverDm2: z.number().int().positive().nullable(),
  areaUpToDm2: z.number().int().positive().nullable(),
  netCents: z.number().int().positive('Цената трябва да е над нула.').max(100_000_000),
})
export type PriceRuleRow = z.infer<typeof rule>
/** Bands of one property type may touch but not overlap; otherwise two prices would fit one home. */
export function overlap(rows: PriceRuleRow[]): boolean {
  const over = (r: PriceRuleRow) => r.areaOverDm2 ?? 0
  const upTo = (r: PriceRuleRow) => r.areaUpToDm2 ?? Infinity
  return rows.some((a, i) => rows.some((b, j) => j > i && a.propertyType === b.propertyType && over(a) < upTo(b) && over(b) < upTo(a)))
}
/** Replaces the whole price list of a package. Submitted requests keep their own copy. */
export async function savePriceRules(actorId: string, packageId: string, raw: unknown) {
  const rows = z.array(rule).max(20).parse(raw)
  if (rows.some((r) => r.areaOverDm2 !== null && r.areaUpToDm2 !== null && r.areaOverDm2 >= r.areaUpToDm2)) throw new AppError(422, '„Над“ трябва да е по-малко от „до“.', 'invalid')
  if (overlap(rows)) throw new AppError(422, 'Два реда за един вид имот се застъпват. Поправете площите.', 'invalid')
  await db.$transaction(async (tx) => {
    // Lock the package so two parallel saves cannot mix their rows.
    const locked = await tx.$queryRaw<unknown[]>`SELECT id FROM packages WHERE id = ${packageId}::uuid FOR UPDATE`
    if (!locked.length) throw notFound()
    await tx.priceRule.deleteMany({ where: { packageId } })
    await tx.priceRule.createMany({ data: rows.map((r) => ({ ...r, packageId })) })
    await audit({ actorId, action: 'price_rules.update', entity: 'package', entityId: packageId, details: { rows: rows.length } }, tx)
  })
}
