import 'server-only'
import { z } from 'zod'
import { forbiddenWord } from '@/domain/wording'
import { parseScaled } from '@/domain/units'

/** Text that may reach a client. */
export const publicText = (max: number, min = 0) =>
  z.string().trim().min(min, min ? 'Попълнете полето.' : undefined).max(max, `Най-много ${max} знака.`).superRefine((s, ctx) => {
    const w = forbiddenWord(s)
    if (w) ctx.addIssue({ code: 'custom', message: `Думата „${w}“ не се използва.` })
  })
/** One value per line. */
export const lines = (s: FormDataEntryValue | null) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean)
export const intField = (min: number, max: number) => z.string().trim().regex(/^\d+$/, 'Напишете цяло число.').transform(Number).pipe(z.number().min(min, `Най-малко ${min}.`).max(max, `Най-много ${max}.`))
/** "150,50" -> 15050; '' -> null */
export const euroOrNull = z.string().trim().transform((s, ctx) => {
  if (!s) return null
  const cents = parseScaled(s, 2)
  if (cents === null) ctx.addIssue({ code: 'custom', message: 'Напишете сума, например 150 или 150,50.' })
  return cents
})
/** Names of the fields that differ, for the audit log: never the values. */
export const changedFields = <T extends object>(before: Partial<T>, after: Partial<T>) =>
  (Object.keys(after) as (keyof T & string)[]).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
