'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { normalizePhone } from '@/domain/phone'
import { parseArea, parseScaled } from '@/domain/units'
import { requireUser } from '@/server/auth/session'
import { discardDraft, editDraft, openDraft, publishDraft } from '@/server/config/checklist'
import { euroOrNull, intField, lines, publicText } from '@/server/config/common'
import { saveSettings } from '@/server/config/general'
import { createPerson, resetPassword, resetSecondFactor, setPersonActive, updatePerson } from '@/server/config/people'
import { savePackage, savePriceRules } from '@/server/config/prices'
import { deleteRecommendation, saveRecommendation } from '@/server/config/recommendations'
import { action, AppError, notFound, type ActionResult } from '@/server/errors'
import { TEMPLATES, unknownPlaceholders } from '@/server/messaging/templates'
import { getSetting } from '@/server/settings'
import type { Saved } from './action-form'

const id = z.uuid()
const s = (f: FormData, k: string) => String(f.get(k) ?? '')
const on = (f: FormData, k: string) => f.get(k) === 'on'

/** Every change: admin only, then refresh what is on screen. */
async function change(fn: (actorId: string) => Promise<Saved | void>): Promise<ActionResult<Saved>> {
  return action(async () => {
    const user = await requireUser('admin')
    const r = await fn(user.id)
    revalidatePath('/admin/settings', 'layout')
    return r ?? undefined
  })
}

// Prices
export async function savePackageAction(packageId: string, f: FormData) {
  return change(async (actor) => {
    const { durationMin } = z.object({ durationMin: intField(15, 600) }).parse({ durationMin: s(f, 'durationMin') })
    await savePackage(actor, id.parse(packageId), {
      name: s(f, 'name'), audience: s(f, 'audience'), durationLabel: s(f, 'durationLabel'), durationMin, includes: lines(f.get('includes')), featured: on(f, 'featured'), active: on(f, 'active'),
    })
  })
}
export async function savePriceRulesAction(packageId: string, f: FormData) {
  return change(async (actor) => {
    const [types, over, upTo, net] = ['propertyType', 'over', 'upTo', 'net'].map((k) => f.getAll(k).map((v) => String(v).trim()))
    const area = (v: string, row: number) => {
      if (!v) return null
      const a = parseArea(v)
      if (!a) throw new AppError(422, `Ред ${row}: проверете площта.`, 'invalid')
      return a
    }
    const rows = types!.flatMap((propertyType, i) => {
      // A row without a price is a removed row.
      if (!net![i]) return []
      const netCents = parseScaled(net![i]!, 2)
      if (!netCents) throw new AppError(422, `Ред ${i + 1}: проверете цената.`, 'invalid')
      return [{ propertyType, areaOverDm2: area(over![i]!, i + 1), areaUpToDm2: area(upTo![i]!, i + 1), netCents }]
    })
    await savePriceRules(actor, id.parse(packageId), rows)
  })
}
export async function saveVat(f: FormData) {
  return change(async (actor) => {
    const vatRateBp = parseScaled(s(f, 'vat'), 2)
    if (vatRateBp === null || vatRateBp > 10_000) throw new AppError(422, 'Напишете процент между 0 и 100.', 'invalid')
    await saveSettings(actor, { vatRateBp })
  })
}

// Work
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Изберете час.')
export async function saveWork(f: FormData) {
  return change(async (actor) => {
    const d = z.object({
      days: z.array(z.coerce.number().int().min(1).max(7)).min(1, 'Изберете поне един ден.'), from: clock, to: clock, travel: intField(0, 480),
    }).refine((x) => x.from < x.to, { path: ['to'], error: 'Краят трябва да е след началото.' })
      .parse({ days: f.getAll('days'), from: s(f, 'from'), to: s(f, 'to'), travel: s(f, 'travel') })
    await saveSettings(actor, { workingHours: { days: d.days.sort(), from: d.from, to: d.to }, travelMinutes: d.travel })
  })
}
export async function saveRegions(f: FormData) {
  return change(async (actor) => {
    const regions = [...new Set(lines(f.get('regions')).map((x) => x.toLowerCase().slice(0, 80)))]
    if (!regions.length) throw new AppError(422, 'Напишете поне един регион.', 'invalid')
    await saveSettings(actor, { regions })
  })
}

// Company, report, data
export async function saveCompany(f: FormData) {
  return change(async (actor) => {
    const email = z.union([z.literal(''), z.email('Проверете имейла.')])
    const d = z.object({
      name: publicText(200), uic: z.string().trim().regex(/^(\d{9}|\d{13})?$/, 'ЕИК е 9 или 13 цифри.'), address: publicText(300), phone: publicText(60), email: z.string().trim().pipe(email),
      contactPhone: z.string().transform((v, ctx) => {
        const p = normalizePhone(v)
        if (!p) ctx.addIssue({ code: 'custom', message: 'Проверете телефона.' })
        return p ?? ''
      }),
      teamEmail: z.string().trim().pipe(email),
    }).parse(Object.fromEntries(['name', 'uic', 'address', 'phone', 'email', 'contactPhone', 'teamEmail'].map((k) => [k, s(f, k)])))
    const { contactPhone, teamEmail, ...company } = d
    await saveSettings(actor, { company, contactPhone, teamEmail })
  })
}
export async function saveReport(f: FormData) {
  return change(async (actor) => {
    const d = z.object({ reportScopeText: publicText(4000, 20), reportLinkDays: intField(1, 3650) }).parse({ reportScopeText: s(f, 'reportScopeText'), reportLinkDays: s(f, 'reportLinkDays') })
    await saveSettings(actor, d)
  })
}
export async function saveRetention(f: FormData) {
  return change(async (actor) => {
    const raw = s(f, 'retentionMonths').trim()
    await saveSettings(actor, { retentionMonths: raw ? z.object({ retentionMonths: intField(1, 240) }).parse({ retentionMonths: raw }).retentionMonths : null })
  })
}

// Messages
export async function saveTemplate(key: string, f: FormData) {
  return change(async (actor) => {
    const template = TEMPLATES[key]
    if (!template) throw notFound()
    const known = (v: string) => unknownPlaceholders(key, v).length === 0
    const all = { ...(await getSetting('messageTemplates')) }
    if (s(f, 'mode') === 'default') delete all[key]
    else all[key] = z.object({
      subject: template.channel === 'sms' ? z.literal('') : publicText(200, 1).refine(known, 'Има непозната дума в скоби { }.'),
      body: publicText(4000, 5).refine(known, 'Има непозната дума в скоби { }.'),
    }).parse({ subject: s(f, 'subject'), body: s(f, 'body') })
    await saveSettings(actor, { messageTemplates: all })
  })
}

// People
const person = (f: FormData) => ({
  name: s(f, 'name'), email: s(f, 'email'), phone: s(f, 'phone'), roles: f.getAll('roles') as 'admin'[],
  feeCents: z.object({ fee: euroOrNull }).parse({ fee: s(f, 'fee') }).fee,
})
export async function createPersonAction(f: FormData) {
  return change(async (actor) => {
    const { password } = await createPerson(actor, person(f))
    return { message: 'Готово. Дайте тази временна парола лично. Няма да я покажем пак.', secret: password }
  })
}
export async function updatePersonAction(personId: string, f: FormData) {
  return change((actor) => updatePerson(actor, id.parse(personId), person(f)))
}
export async function setActiveAction(personId: string, active: boolean) {
  return change((actor) => setPersonActive(actor, id.parse(personId), active))
}
export async function resetPasswordAction(personId: string) {
  return change(async (actor) => ({ message: 'Нова временна парола. Старата вече не важи. Няма да я покажем пак.', secret: await resetPassword(actor, id.parse(personId)) }))
}
export async function resetSecondFactorAction(personId: string) {
  return change(async (actor) => { await resetSecondFactor(actor, id.parse(personId)); return { message: 'Готово. При следващия вход ще се настрои ново приложение.' } })
}

// Recommendations
export async function saveRecommendationAction(recommendationId: string | null, f: FormData) {
  return change((actor) => saveRecommendation(actor, recommendationId && id.parse(recommendationId), {
    matchKey: s(f, 'matchKey'), title: s(f, 'title'), text: s(f, 'text'), specialist: s(f, 'specialist'), due: s(f, 'due') as '', active: on(f, 'active'),
  }))
}
export async function deleteRecommendationAction(recommendationId: string) {
  return change((actor) => deleteRecommendation(actor, id.parse(recommendationId)))
}

// Checklist
export async function openDraftAction(): Promise<ActionResult<Saved>> {
  return action(async () => {
    const user = await requireUser('admin')
    redirect(`/admin/settings/checklist/${await openDraft(user.id)}`)
  })
}
export async function approveAction(versionId: string, kind: string, key: string, field: string | null, approved: boolean) {
  return change((actor) => editDraft(actor, id.parse(versionId), { op: 'approve', kind, key, field, approved }))
}
export async function editItemAction(versionId: string, key: string, f: FormData) {
  return change((actor) => editDraft(actor, id.parse(versionId), {
    op: 'item', key, label: s(f, 'label'), enabled: on(f, 'enabled'), minPackage: s(f, 'minPackage'), onNo: s(f, 'onNo'), severity: s(f, 'severity'), options: lines(f.get('options')),
  }))
}
export async function editSectionAction(versionId: string, key: string, f: FormData) {
  return change((actor) => editDraft(actor, id.parse(versionId), { op: 'section', key, title: s(f, 'title'), enabled: on(f, 'enabled'), minPackage: s(f, 'minPackage') }))
}
export async function addItemAction(versionId: string, group: string, f: FormData) {
  return change((actor) => editDraft(actor, id.parse(versionId), { op: 'add', group, label: s(f, 'label'), type: s(f, 'type'), minPackage: s(f, 'minPackage'), options: lines(f.get('options')) }))
}
export async function editRuleAction(versionId: string, key: string, f: FormData) {
  return change((actor) => {
    const params = Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith('params.')).map(([k, v]) => [k.slice(7), Number(String(v).trim().replace(',', '.') || NaN)]))
    return editDraft(actor, id.parse(versionId), { op: 'rule', key, text: s(f, 'text'), norm: s(f, 'norm'), confirmed: on(f, 'confirmed'), params })
  })
}
export async function publishAction(versionId: string, f: FormData): Promise<ActionResult<Saved>> {
  return action(async () => {
    const user = await requireUser('admin')
    await publishDraft(user.id, id.parse(versionId), s(f, 'label'))
    revalidatePath('/admin/settings', 'layout')
    redirect('/admin/settings/checklist')
  })
}
export async function discardAction(versionId: string): Promise<ActionResult<Saved>> {
  return action(async () => {
    const user = await requireUser('admin')
    await discardDraft(user.id, id.parse(versionId))
    revalidatePath('/admin/settings', 'layout')
    redirect('/admin/settings/checklist')
  })
}
