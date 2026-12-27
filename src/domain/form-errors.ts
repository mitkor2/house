import type { ZodType } from 'zod'

export type FormErrors = Record<string, string>
/** The first problem of every field, for a form that checks itself before sending. Browser only, so PHP has no twin. */
export function formErrors(schema: ZodType, values: unknown): FormErrors {
  const out: FormErrors = {}
  for (const i of schema.safeParse(values).error?.issues ?? []) out[String(i.path[0])] ??= i.message
  return out
}
