import { z } from 'zod'
import type { AnswerValue, Checklist, InspectionContext } from './types'

const int = z.number().int().min(0).max(10_000_000)
const dims = z.object({ length: int.nullish(), width: int.nullish(), height: int.nullish() })

const simple = [
  z.object({ t: z.literal('na') }),
  z.object({
    t: z.literal('not_checked'),
    reason: z.enum(['no_access', 'behind_furniture', 'no_device', 'no_plan', 'other']),
    detail: z.string().max(500).optional(),
  }),
  z.object({ t: z.literal('check'), v: z.enum(['yes', 'no', 'extra']) }),
  z.object({ t: z.literal('count'), fact: int.nullable(), project: int.nullish(), split: z.record(z.string().max(40), int).optional() }),
  z.object({ t: z.literal('number'), fact: int.nullable(), project: int.nullish() }),
  z.object({ t: z.literal('dimensions'), fact: dims, project: dims.optional() }),
  z.object({ t: z.literal('choice'), v: z.string().max(100) }),
  z.object({ t: z.literal('multi'), v: z.array(z.string().max(100)).max(30) }),
  z.object({ t: z.literal('text'), v: z.string().max(4000) }),
  z.object({ t: z.literal('yesno'), v: z.boolean() }),
  z.object({ t: z.literal('photo'), photoId: z.uuid() }),
] as const

export const answerValueSchema: z.ZodType<AnswerValue> = z.union([
  z.discriminatedUnion('t', simple),
  z.object({
    t: z.literal('repeater'),
    entries: z.array(z.object({ id: z.uuid(), fields: z.record(z.string().max(60), z.discriminatedUnion('t', simple)) })).max(100),
  }),
]) as z.ZodType<AnswerValue>

export const contextSchema: z.ZodType<InspectionContext> = z.object({
  propertyType: z.enum(['apartment', 'house']),
  stage: z.enum(['old', 'new']),
  construction: z.enum(['panel', 'epk', 'brick', 'monolith', 'wood_beam', 'unknown']),
  floor: z.number().int().min(-5).max(100).nullable(),
  above20m: z.boolean(),
  hasGas: z.boolean(),
  hasPlan: z.boolean(),
})

const level = z.enum(['basic', 'detailed', 'full'])
const flags = {
  proposed: z.boolean().optional(), draft: z.boolean().optional(), approved: z.boolean().optional(), enabled: z.boolean().optional(),
  minPackage: level.optional(), showIf: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])).optional(), note: z.string().optional(),
}
const item = z.looseObject({
  key: z.string().regex(/^[a-z0-9_]+$/),
  label: z.string().min(1),
  type: z.enum(['check', 'count', 'number', 'dimensions', 'dimensions2', 'choice', 'multi', 'condition', 'text', 'photos', 'photo', 'repeater', 'room_ref', 'yesno', 'auto']),
  onNo: z.enum(['finding', 'info']).optional(),
  severity: z.enum(['red', 'yellow']).optional(),
  options: z.array(z.string()).optional(),
  rules: z.array(z.string()).optional(),
  ...flags,
})
const severity = z.enum(['red', 'yellow', 'green', 'info'])

/** Structural check plus references: every block, rule and showIf target must exist. */
export const checklistSchema = z
  .looseObject({
    version: z.string(),
    source: z.string(),
    answers: z.record(z.string(), z.string()),
    conventions: z.array(z.string()),
    conditionScale: z.array(z.string()).min(2),
    general: z.array(z.looseObject({ key: z.string(), title: z.string().min(1), items: z.array(item), ...flags })),
    blocks: z.record(z.string(), z.looseObject({ title: z.string().min(1), items: z.array(item) })),
    rooms: z.record(z.string(), z.looseObject({ title: z.string().min(1), blocks: z.array(z.string()) })),
    rules: z.array(z.looseObject({ key: z.string(), text: z.string(), params: z.record(z.string(), z.number()).optional(), severity: z.union([severity, z.object({ new: severity, old: severity })]), confirmed: z.boolean() })),
  })
  .superRefine((c, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
    const items = [...c.general.flatMap((s) => s.items), ...Object.values(c.blocks).flatMap((b) => b.items)]
    const keys = new Set<string>()
    const ruleKeys = new Set(c.rules.map((r) => r.key))
    for (const i of items) {
      if (keys.has(i.key)) fail(`Повтарящ се ключ: ${i.key}`)
      keys.add(i.key)
      for (const r of i.rules ?? []) if (!ruleKeys.has(r)) fail(`Непознато правило: ${r}`)
    }
    for (const i of items)
      for (const k of Object.keys(i.showIf ?? {}))
        if (k.startsWith('answer:') && !keys.has(k.slice(7))) fail(`Непознат въпрос в условие: ${k}`)
    for (const r of Object.values(c.rooms)) for (const b of r.blocks) if (!c.blocks[b]) fail(`Непознат блок: ${b}`)
  })

export const parseChecklist = (raw: unknown): Checklist => checklistSchema.parse(raw) as unknown as Checklist
