import 'server-only'
import { z } from 'zod'
import { audit } from '../audit'
import { db } from '../db'
import { notFound } from '../errors'
import { changedFields, publicText } from './common'

export const recommendationSchema = z.object({
  matchKey: z.string().trim().max(120).transform((s) => s || null),
  title: publicText(200, 2),
  text: publicText(2000, 5),
  specialist: publicText(120).transform((s) => s || null),
  due: z.enum(['', 'before_signing', 'before_moving_in', 'within_month', 'at_renovation']).transform((s) => s || null),
  active: z.boolean(),
})
/** id = null creates. */
export async function saveRecommendation(actorId: string, id: string | null, raw: z.input<typeof recommendationSchema>) {
  const data = recommendationSchema.parse(raw)
  await db.$transaction(async (tx) => {
    if (!id) {
      const r = await tx.recommendationTemplate.create({ data, select: { id: true } })
      return audit({ actorId, action: 'recommendation.create', entity: 'recommendation', entityId: r.id }, tx)
    }
    const before = await tx.recommendationTemplate.findUnique({ where: { id } })
    if (!before) throw notFound()
    await tx.recommendationTemplate.update({ where: { id }, data })
    await audit({ actorId, action: 'recommendation.update', entity: 'recommendation', entityId: id, details: { fields: changedFields(before, data) } }, tx)
  })
}
/** Texts already used in findings are copies and stay. */
export async function deleteRecommendation(actorId: string, id: string) {
  await db.$transaction(async (tx) => {
    if (!(await tx.recommendationTemplate.deleteMany({ where: { id } })).count) throw notFound()
    await audit({ actorId, action: 'recommendation.delete', entity: 'recommendation', entityId: id }, tx)
  })
}
