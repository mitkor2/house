import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { applyPatch, diffChecklists, EditError, patchSchema } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import type { Checklist } from '@/domain/checklist/types'
import { audit } from '../audit'
import { db, type Tx } from '../db'
import { AppError, notFound } from '../errors'

const json = (c: Checklist) => JSON.parse(JSON.stringify(c)) as Prisma.InputJsonObject
export const currentChecklist = (tx: Tx = db) => tx.checklistVersion.findFirst({ where: { publishedAt: { not: null } }, orderBy: { version: 'desc' } })

/** One draft at a time. Opens the existing one, else copies the published version. */
export async function openDraft(actorId: string): Promise<string> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hc.checklist'))`
    const draft = await tx.checklistVersion.findFirst({ where: { publishedAt: null }, select: { id: true } })
    if (draft) return draft.id
    const base = await currentChecklist(tx)
    if (!base) throw new AppError(409, 'Няма публикуван въпросник.')
    const created = await tx.checklistVersion.create({ data: { label: base.label, content: base.content as Prisma.InputJsonObject, createdById: actorId }, select: { id: true } })
    await audit({ actorId, action: 'checklist.draft_create', entity: 'checklist_version', entityId: created.id, details: { from: base.id } }, tx)
    return created.id
  })
}
/** The row lock makes parallel edits apply one after another instead of overwriting each other. */
async function lockDraft(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM checklist_versions WHERE id = ${id}::uuid FOR UPDATE`
  const row = await tx.checklistVersion.findUnique({ where: { id } })
  if (!row) throw notFound()
  if (row.publishedAt) throw new AppError(409, 'Публикувана версия не се променя. Направете нова чернова.', 'published')
  return row
}
export async function editDraft(actorId: string, id: string, raw: unknown) {
  const patch = patchSchema.parse(raw)
  await db.$transaction(async (tx) => {
    const row = await lockDraft(tx, id)
    const { checklist, changed, target } = (() => {
      try {
        return applyPatch(parseChecklist(row.content), patch)
      } catch (e) {
        throw e instanceof EditError ? new AppError(422, e.message, 'invalid') : e
      }
    })()
    if (!changed.length) return
    await tx.checklistVersion.update({ where: { id }, data: { content: json(checklist) } })
    await audit({ actorId, action: `checklist.${patch.op}`, entity: 'checklist_version', entityId: id, details: { target, fields: changed } }, tx)
  })
}
/** Inspections already started keep the version they began with. */
export async function publishDraft(actorId: string, id: string, label: string) {
  const name = label.trim().slice(0, 120)
  if (name.length < 2) throw new AppError(422, 'Напишете име на версията.', 'invalid')
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hc.checklist'))`
    const row = await lockDraft(tx, id)
    const next = parseChecklist(row.content)
    const base = await currentChecklist(tx)
    if (base && !diffChecklists(parseChecklist(base.content), next).length) throw new AppError(409, 'Черновата е същата като публикуваната версия.', 'no_changes')
    await tx.checklistVersion.update({ where: { id }, data: { label: name, publishedAt: new Date() } })
    await audit({ actorId, action: 'checklist.publish', entity: 'checklist_version', entityId: id, details: { version: row.version } }, tx)
  })
}
export async function discardDraft(actorId: string, id: string) {
  await db.$transaction(async (tx) => {
    await lockDraft(tx, id)
    await tx.checklistVersion.delete({ where: { id } })
    await audit({ actorId, action: 'checklist.draft_discard', entity: 'checklist_version', entityId: id }, tx)
  })
}
