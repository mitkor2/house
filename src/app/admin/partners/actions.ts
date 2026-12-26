'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { parseScaled } from '@/domain/units'
import { audit } from '@/server/audit'
import { requireUser } from '@/server/auth/session'
import { db, violates } from '@/server/db'
import { action, AppError, notFound, type ActionResult } from '@/server/errors'

const input = z.object({
  name: z.string().trim().min(1, 'Напишете име.').max(200),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,30}$/, 'От 2 до 30 латински букви, цифри или тире.'),
  kind: z.enum(['broker', 'agency', 'credit_consultant', 'other']),
  contact: z.string().trim().max(500).transform((s) => s || null),
  discount: z.string().trim().transform((s, ctx) => {
    if (!s) return null
    const cents = parseScaled(s, 2)
    if (cents === null) ctx.addIssue({ code: 'custom', message: 'Напишете сума в евро, например 15 или 15,50.' })
    return cents
  }),
  active: z.literal('on').optional().transform(Boolean),
})

/** id = null creates. */
export async function savePartner(id: string | null, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return action(async () => {
    const actor = await requireUser('admin')
    const { discount, ...rest } = input.parse(Object.fromEntries(form))
    const data = { ...rest, discountCents: discount }
    try {
      await db.$transaction(async (tx) => {
        const before = id === null ? null : await tx.partner.findUnique({ where: { id: z.uuid().parse(id) } })
        if (id !== null && !before) throw notFound()
        const saved = before ? await tx.partner.update({ where: { id: before.id }, data }) : await tx.partner.create({ data })
        const changed = before ? Object.keys(data).filter((k) => before[k as keyof typeof data] !== data[k as keyof typeof data]) : []
        await audit({ actorId: actor.id, action: before ? 'partner.updated' : 'partner.created', entity: 'partner', entityId: saved.id, details: { changed } }, tx)
      })
    } catch (e) {
      if (violates(e, 'partners_code_key') || (e as { code?: string }).code === 'P2002') throw new AppError(409, 'Този код вече се ползва от друг партньор.', 'code_taken')
      throw e
    }
    revalidatePath('/admin/partners')
    redirect('/admin/partners')
  })
}

export async function deletePartner(id: string, _: ActionResult | null): Promise<ActionResult> {
  return action(async () => {
    const actor = await requireUser('admin')
    const partnerId = z.uuid().parse(id)
    await db.$transaction(async (tx) => {
      if (await tx.request.count({ where: { partnerId } })) throw new AppError(409, 'Партньорът има заявки. Вместо да го триете, го изключете.', 'has_requests')
      const { count } = await tx.partner.deleteMany({ where: { id: partnerId } })
      if (!count) throw notFound()
      await audit({ actorId: actor.id, action: 'partner.deleted', entity: 'partner', entityId: partnerId }, tx)
    })
    revalidatePath('/admin/partners')
    redirect('/admin/partners')
  })
}
