import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import type { Item } from '@/domain/checklist/types'
import { db } from '@/server/db'
import { createManualFinding } from '@/server/findings'
import { addManualFinding, dismissFinding, placeOnPlan, restoreFinding, updateFinding } from '@/server/findings/edit'
import { seedBase, shippedChecklist } from '@/server/seed/base'
import { RECOMMENDATIONS, seedRecommendations } from '@/server/seed/recommendations'
import { answer, createInspection, findings, no, photo, recalc, user, yes } from '../helpers/inspection'

afterAll(() => db.$disconnect())
const railing = { t: 'number', fact: 1100 } as const

async function setup() {
  const engineer = await user('engineer')
  const i = await createInspection(engineer.id)
  const terrace = i.rooms[1]!.id
  await answer(i.id, 'general', 'rcd', no)
  await answer(i.id, terrace, 'railing_h', railing)
  await recalc(i.id)
  const get = async (part: string) => (await findings(i.id)).find((f) => f.dedupeKey.includes(part))!
  return { engineer, i, terrace, get }
}

describe('recalculation', () => {
  it('creates findings once, with recommendation, specialist and term from the library', async () => {
    const { i, get } = await setup()
    await recalc(i.id)
    await recalc(i.id)
    expect(await findings(i.id)).toHaveLength(2)
    expect(await get('rcd')).toMatchObject({ severity: 'red', active: true, source: 'answer', specialist: 'Електротехник', due: 'before_moving_in' })
    expect(await get('railing_h')).toMatchObject({ severity: 'red', ruleKey: 'railing_height', measurement: '1,10 м', specialist: 'Изпълнител на метални конструкции' })
  })
  it('does not duplicate when run in parallel', async () => {
    const { i } = await setup()
    await answer(i.id, 'general', 'panel', no)
    await Promise.all([recalc(i.id), recalc(i.id), recalc(i.id)])
    expect(await findings(i.id)).toHaveLength(3)
  })
  it('keeps manual edits, and refreshes only what nobody touched', async () => {
    const { engineer, i, terrace, get } = await setup()
    const f = await get('railing_h')
    await updateFinding(engineer, 'engineer', i.id, f.id, { title: 'Мой текст', recommendation: 'Моя препоръка' })
    await answer(i.id, terrace, 'railing_h', { t: 'number', fact: 1050 })
    await recalc(i.id)
    const after = await get('railing_h')
    expect(after).toMatchObject({ id: f.id, title: 'Мой текст', recommendation: 'Моя препоръка', measurement: '1,05 м' })
    expect(after.observed).toContain('1,05 м')
  })
  it('switches a stale finding off without losing edits, and back on', async () => {
    const { engineer, i, get } = await setup()
    const f = await get('rcd')
    await updateFinding(engineer, 'engineer', i.id, f.id, { observed: 'Описах го сам.', severity: 'yellow', severityReason: 'Има отделна защита по кръгове.' })
    await answer(i.id, 'general', 'rcd', yes)
    await recalc(i.id)
    expect(await get('rcd')).toMatchObject({ active: false, observed: 'Описах го сам.' })
    await answer(i.id, 'general', 'rcd', no)
    await recalc(i.id)
    expect(await get('rcd')).toMatchObject({ id: f.id, active: true, observed: 'Описах го сам.', severity: 'yellow', suggestedSeverity: 'red' })
  })
  it('keeps a dismissed finding dismissed until it is restored', async () => {
    const { engineer, i, get } = await setup()
    const f = await get('rcd')
    await expect(dismissFinding(engineer, i.id, f.id, ' ')).rejects.toThrow()
    await dismissFinding(engineer, i.id, f.id, 'Отговорът е за друго табло.')
    await recalc(i.id)
    expect(await get('rcd')).toMatchObject({ active: false, dismissedReason: 'Отговорът е за друго табло.' })
    await restoreFinding(engineer, i.id, f.id)
    expect(await get('rcd')).toMatchObject({ active: true, dismissedReason: null })
  })
  it('attaches the photos of the question, unless a person chose the photos', async () => {
    const { engineer, i, terrace, get } = await setup()
    const a = await photo(i.id, terrace, 'railing_h')
    await photo(i.id, terrace, 'slope_out')
    await photo(i.id, terrace, 'railing_h', { kind: 'plan' })
    await recalc(i.id)
    await recalc(i.id)
    const f = await get('railing_h')
    expect(f.photos.map((p) => p.photoId)).toEqual([a])
    await updateFinding(engineer, 'engineer', i.id, f.id, { photoIds: [] })
    await recalc(i.id)
    expect((await get('railing_h')).photos).toEqual([])
  })
  it('drops findings of a removed room, manual ones too, and brings them back with it', async () => {
    const { engineer, i, terrace } = await setup()
    await addManualFinding(engineer, i.id, { id: randomUUID(), scope: terrace, title: 'Ръчна', observed: 'Видях.', severity: 'yellow' })
    const active = async () => (await findings(i.id)).filter((f) => f.scope === terrace && f.active).length
    expect(await active()).toBe(2)
    await db.inspectionRoom.update({ where: { id: terrace }, data: { deletedAt: new Date() } })
    await recalc(i.id)
    expect(await active()).toBe(0)
    await db.inspectionRoom.update({ where: { id: terrace }, data: { deletedAt: null } })
    await recalc(i.id)
    expect(await active()).toBe(2)
  })
})

describe('editing', () => {
  it('asks for a reason when the level changes, and none to return to the suggestion', async () => {
    const { engineer, i, get } = await setup()
    const f = await get('rcd')
    await expect(updateFinding(engineer, 'engineer', i.id, f.id, { severity: 'yellow' })).rejects.toThrow(/Напишете защо/)
    await updateFinding(engineer, 'engineer', i.id, f.id, { severity: 'yellow', severityReason: 'Причина' })
    await updateFinding(engineer, 'engineer', i.id, f.id, { severity: 'red' })
    expect(await get('rcd')).toMatchObject({ severity: 'red', severityReason: null, editedFields: [] })
  })
  it('never lowers or dismisses a railing below the norm', async () => {
    const { engineer, i, get } = await setup()
    const f = await get('railing_h')
    for (const severity of ['yellow', 'info'] as const)
      await expect(updateFinding(engineer, 'engineer', i.id, f.id, { severity, severityReason: 'Причина' })).rejects.toThrow(/остава червен/)
    await expect(dismissFinding(engineer, i.id, f.id, 'Причина')).rejects.toMatchObject({ code: 'locked' })
    // Even a level forced into the database comes back.
    await db.finding.update({ where: { id: f.id }, data: { severity: 'yellow', editedFields: ['severity'] } })
    await recalc(i.id)
    expect((await get('railing_h')).severity).toBe('red')
  })
  it("answers 404 for another engineer's inspection, a foreign finding and a foreign photo", async () => {
    const { engineer, i, get } = await setup()
    const other = await setup()
    const f = await get('rcd')
    for (const stranger of [other.engineer, await user('engineer', 'admin'), await user('reviewer')])
      await expect(updateFinding(stranger, 'engineer', i.id, f.id, { title: 'x' })).rejects.toMatchObject({ status: 404 })
    await expect(updateFinding(engineer, 'engineer', i.id, (await other.get('rcd')).id, { title: 'x' })).rejects.toMatchObject({ status: 404 })
    const foreign = await photo(other.i.id, 'general', 'rcd')
    await expect(updateFinding(engineer, 'engineer', i.id, f.id, { photoIds: [foreign] })).rejects.toMatchObject({ status: 404 })
  })
  it('is closed after submission', async () => {
    const { engineer, i, get } = await setup()
    await db.request.update({ where: { id: i.requestId }, data: { status: 'submitted' } })
    await expect(updateFinding(engineer, 'engineer', i.id, (await get('rcd')).id, { title: 'x' })).rejects.toMatchObject({ code: 'wrong_state' })
  })
  it('refuses words the company never uses', async () => {
    const { engineer, i, get } = await setup()
    await expect(updateFinding(engineer, 'engineer', i.id, (await get('rcd')).id, { recommendation: 'Ние гарантираме резултата.' })).rejects.toThrow()
  })
  it('places points on the uploaded plan and clears them when the plan changes', async () => {
    const { engineer, i, get } = await setup()
    const plan = await photo(i.id, 'general', null, { kind: 'plan' })
    const f = await get('rcd')
    await placeOnPlan(engineer, i.id, f.id, plan, { x: 0.25, y: 0.5 })
    expect(await get('rcd')).toMatchObject({ planX: 0.25, planY: 0.5 })
    await expect(placeOnPlan(engineer, i.id, f.id, plan, { x: 1.2, y: 0 })).rejects.toThrow()
    const newer = await photo(i.id, 'general', null, { kind: 'plan' })
    await placeOnPlan(engineer, i.id, (await get('railing_h')).id, newer, { x: 0.1, y: 0.1 })
    expect((await get('rcd')).planX).toBeNull()
    expect((await db.inspection.findUniqueOrThrow({ where: { id: i.id } })).planPhotoId).toBe(newer)
  })
})

describe('manual findings from the device', () => {
  it('are idempotent, and link photos that arrive later', async () => {
    const { i, terrace } = await setup()
    const id = randomUUID()
    const early = await photo(i.id, terrace, null)
    const late = randomUUID()
    const call = () => db.$transaction((tx) => createManualFinding(tx, { id, inspectionId: i.id, scope: terrace, questionKey: null, title: 'Т', observed: 'О', severity: 'red', photoIds: [early, late] }))
    await call()
    await call()
    const mine = async () => (await findings(i.id)).filter((f) => f.id === id)
    expect(await mine()).toHaveLength(1)
    expect((await mine())[0]).toMatchObject({ dedupeKey: `manual:${id}`, source: 'manual', photos: [{ photoId: early }] })
    const marked = await photo(i.id, terrace, null, { entryId: id })
    await recalc(i.id)
    expect((await mine())[0]!.photos.map((p) => p.photoId)).toEqual([early, marked])
    expect((await mine())[0]!.active).toBe(true)
  })
  it('cannot be written into another inspection', async () => {
    const [a, b] = [await setup(), await setup()]
    const f = { id: randomUUID(), questionKey: null, title: 'Т', observed: 'О', severity: 'red' as const, photoIds: [] }
    await db.$transaction((tx) => createManualFinding(tx, { ...f, inspectionId: a.i.id, scope: 'general' }))
    await expect(db.$transaction((tx) => createManualFinding(tx, { ...f, inspectionId: b.i.id, scope: 'general' }))).rejects.toMatchObject({ status: 404 })
    await expect(db.$transaction((tx) => createManualFinding(tx, { ...f, id: randomUUID(), inspectionId: a.i.id, scope: b.terrace }))).rejects.toMatchObject({ status: 422 })
  })
})

describe('recommendation library', () => {
  it('covers every question and rule that can give red or yellow', async () => {
    const c = await shippedChecklist()
    const keys = new Set(RECOMMENDATIONS.map(([k]) => k))
    const items = [...c.general.flatMap((s) => s.items), ...Object.values(c.blocks).flatMap((b) => b.items)]
    const can = (i: Item) => i.type === 'check' && i.onNo === 'finding'
    const needed = [
      ...items.filter(can).map((i) => i.key),
      ...items.flatMap((i) => (i.fields ?? []).filter(can).map((f) => `${i.key}.${f.key}`)),
      ...c.rules.filter((r) => Object.values(typeof r.severity === 'string' ? [r.severity] : r.severity).some((s) => s === 'red' || s === 'yellow')).map((r) => r.key),
    ]
    expect(needed.filter((k) => !keys.has(k))).toEqual([])
    expect(keys.size).toBe(RECOMMENDATIONS.length)
    for (const [, , text] of RECOMMENDATIONS) expect(text).not.toMatch(/€|лв|евро|сертифициран|гарантираме|патентован/i)
  })
  it('is seeded once and never overwrites the admin', async () => {
    await seedBase(db)
    await db.recommendationTemplate.updateMany({ where: { matchKey: 'rcd' }, data: { text: 'Редактирано', active: false } })
    await seedRecommendations(db)
    expect(await db.recommendationTemplate.count()).toBe(RECOMMENDATIONS.length)
    expect(await db.recommendationTemplate.findFirstOrThrow({ where: { matchKey: 'rcd' } })).toMatchObject({ text: 'Редактирано', active: false })
  })
})
