import 'server-only'
import { z } from 'zod'
import { approvals, groups } from '@/domain/checklist/edit'
import { parseChecklist } from '@/domain/checklist/schema'
import type { Checklist } from '@/domain/checklist/types'
import { currentChecklist } from '../config/checklist'
import { db } from '../db'

/** What the settings screens show. Every caller is an admin. */
const isId = (id: string) => z.uuid().safeParse(id).success
const undecided = (c: Checklist | null) => ({ waiting: c ? approvals(c).filter((a) => !a.approved).length : 0, rules: c ? c.rules.filter((r) => !r.confirmed).length : 0 })

export async function openQuestions() {
  const [version, unpriced, engineers] = await Promise.all([
    currentChecklist(),
    db.package.findMany({ where: { active: true, priceRules: { none: {} } }, select: { name: true }, orderBy: { sortOrder: 'asc' } }),
    db.user.count({ where: { active: true, roles: { some: { role: 'engineer' } } } }),
  ])
  return { ...undecided(version && parseChecklist(version.content)), unpriced: unpriced.map((p) => p.name), engineers }
}
export async function checklistVersions() {
  const [rows, current] = await Promise.all([
    db.checklistVersion.findMany({ orderBy: { version: 'desc' }, select: { id: true, version: true, label: true, publishedAt: true, createdAt: true, _count: { select: { inspections: true } } } }), currentChecklist(),
  ])
  return { versions: rows.map(({ _count, ...v }) => ({ ...v, inspections: _count.inspections })), ...undecided(current && parseChecklist(current.content)) }
}
export const checklistVersion = async (id: string) => (isId(id) ? db.checklistVersion.findUnique({ where: { id }, select: { id: true, version: true, label: true, publishedAt: true, content: true } }) : null)

export const packagesWithPrices = async () => db.package.findMany({
  orderBy: { sortOrder: 'asc' },
  select: {
    id: true, name: true, audience: true, durationLabel: true, durationMin: true, includes: true, featured: true, active: true,
    priceRules: { orderBy: [{ propertyType: 'asc' }, { areaOverDm2: { sort: 'asc', nulls: 'first' } }], select: { propertyType: true, areaOverDm2: true, areaUpToDm2: true, netCents: true } },
  },
})

/** `targets`: what a recommendation can be offered for, [key, words]. */
export async function recommendationLibrary() {
  const [rows, version] = await Promise.all([
    db.recommendationTemplate.findMany({ orderBy: [{ active: 'desc' }, { title: 'asc' }], select: { id: true, matchKey: true, title: true, text: true, specialist: true, due: true, active: true } }), currentChecklist(),
  ])
  const c = version && parseChecklist(version.content)
  const targets: [string, string][] = c ? [
    ...c.rules.map((r): [string, string] => [r.key, `Правило: ${r.text}`]),
    ...groups(c).flatMap((g) => g.items.filter((i) => i.type === 'check' || i.type === 'condition').map((i): [string, string] => [i.key, `${g.title}: ${i.label}`])),
  ] : []
  return { rows, targets }
}

export async function peopleList() {
  const rows = await db.user.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }], select: { id: true, name: true, email: true, active: true, roles: { select: { role: true } } } })
  return rows.map((p) => ({ ...p, roles: p.roles.map((r) => r.role) }))
}
/** `visits`: confirmed ones still to come. */
export async function personDetail(id: string) {
  const p = isId(id) ? await db.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, email: true, phone: true, active: true, feeCents: true, totpEnabledAt: true, roles: { select: { role: true } },
      _count: { select: { appointments: { where: { status: 'active', startsAt: { gt: new Date() } } } } },
    },
  }) : null
  if (!p) return null
  const { _count, roles, totpEnabledAt, ...rest } = p
  return { ...rest, roles: roles.map((r) => r.role), secondFactor: totpEnabledAt !== null, visits: _count.appointments }
}

/** Newest first, `size` rows. `older` tells whether there are more. */
export async function auditRows({ before, entity, size }: { before: string | null; entity: string; size: number }) {
  const rows = await db.auditLog.findMany({ where: { ...(before ? { id: { lt: BigInt(before) } } : {}), ...(entity ? { entity } : {}) }, orderBy: { id: 'desc' }, take: size + 1 })
  const page = rows.slice(0, size)
  const actors = new Map((await db.user.findMany({ where: { id: { in: [...new Set(page.flatMap((r) => r.actorId ?? []))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
  const numbers = new Map((await db.request.findMany({ where: { id: { in: page.filter((r) => r.entity === 'request').flatMap((r) => r.entityId ?? []) } }, select: { id: true, number: true } })).map((r) => [r.id, r.number]))
  return {
    older: rows.length > size,
    rows: page.map((r) => ({
      id: String(r.id), createdAt: r.createdAt, action: r.action, entity: r.entity, entityId: r.entityId, details: r.details,
      actor: r.actorId ? (actors.get(r.actorId) ?? 'Изтрит профил') : 'Системата', number: (r.entityId && numbers.get(r.entityId)) || null,
    })),
  }
}
