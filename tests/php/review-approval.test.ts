import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { answer, createInspection, findings, no, photo, recalc, user, yes } from '../helpers/inspection'

/** Twin of tests/integration/review-approval.test.ts: messages and versions are read from the database instead of mocks. */
const calls = vi.hoisted(() => ({ queued: [] as string[] }))
vi.mock('@/server/queue', () => ({ enqueue: async (name: string) => { if (name !== 'message.send') calls.queued.push(name) } }))
const { db } = await import('@/server/db')
const { missingAnswers, reportDueAt, submitInspection } = await import('@/server/inspections/submit')
const { updateFinding } = await import('@/server/findings/edit')
const { loadInspectionView } = await import('@/server/findings/view')
const { approveInspection, assertCanOpenReview, reopenForCorrection, returnToEngineer, reviewQueue, saveSummary, startReview } = await import('@/server/review')

afterAll(() => db.$disconnect())
beforeEach(() => { calls.queued = [] })
const missingKey = (m: { scope: string; questionKey: string }) => `${m.scope}|${m.questionKey}`
const notified = async (requestId: string) => (await db.messageLog.findMany({ where: { requestId }, orderBy: { createdAt: 'asc' } })).map((m) => m.template)
const versions = (inspectionId: string) => db.reportVersion.findMany({ where: { report: { inspectionId } }, orderBy: { version: 'asc' } })

const status = async (requestId: string) => (await db.request.findUniqueOrThrow({ where: { id: requestId } })).status
const allMissing = async (id: string) => (await missingAnswers(id)).map(missingKey)

/** Red finding with a photo and a yellow one, submitted by its engineer. */
async function submitted(...engineerRoles: 'admin'[]) {
  const engineer = await user('engineer', ...engineerRoles)
  const i = await createInspection(engineer.id)
  await answer(i.id, 'general', 'rcd', no, 'вътрешна бележка на инженера')
  await answer(i.id, 'general', 'labels', no)
  await photo(i.id, 'general', 'rcd')
  await submitInspection(engineer, i.id, { confirmedMissing: await allMissing(i.id) })
  return { engineer, i }
}
async function inReview() {
  const s = await submitted()
  const reviewer = await user('admin')
  await startReview(reviewer, s.i.id)
  return { ...s, reviewer }
}

describe('submission', () => {
  it('stops on unanswered questions until each one is confirmed', async () => {
    const engineer = await user('engineer')
    const i = await createInspection(engineer.id)
    await expect(submitInspection(engineer, i.id, { confirmedMissing: [] })).rejects.toMatchObject({ code: 'missing_answers' })
    const list = await allMissing(i.id)
    expect(list).toContain('general|pe')
    await expect(submitInspection(engineer, i.id, { confirmedMissing: list.filter((k) => k !== 'general|pe') })).rejects.toMatchObject({ code: 'missing_answers' })
    const reviewer = await user('admin')
    await submitInspection(engineer, i.id, { confirmedMissing: list })
    expect(await status(i.requestId)).toBe('submitted')
    expect(new Set(await notified(i.requestId))).toEqual(new Set(['reviewer.inspection_submitted']))
    expect((await db.messageLog.findMany({ where: { requestId: i.requestId } })).map((m) => m.recipient)).toContain((await db.user.findUniqueOrThrow({ where: { id: reviewer.id } })).email)
    // Confirming does not answer the question for the engineer.
    expect(await db.answer.count({ where: { inspectionId: i.id } })).toBe(0)
  })
  it('a red finding without a photo needs a written reason', async () => {
    const engineer = await user('engineer')
    const i = await createInspection(engineer.id)
    await answer(i.id, 'general', 'rcd', no)
    const go = async () => submitInspection(engineer, i.id, { confirmedMissing: await allMissing(i.id) })
    await expect(go()).rejects.toMatchObject({ code: 'red_without_photo' })
    expect(await status(i.requestId)).toBe('in_progress')
    await recalc(i.id)
    await updateFinding(engineer, 'engineer', i.id, (await findings(i.id))[0]!.id, { noPhotoReason: 'Таблото е в заключен шкаф.' })
    await go()
    expect(await status(i.requestId)).toBe('submitted')
  })
  it('a deleted photo does not count', async () => {
    const engineer = await user('engineer')
    const i = await createInspection(engineer.id)
    await answer(i.id, 'general', 'rcd', no)
    const p = await photo(i.id, 'general', 'rcd')
    await recalc(i.id)
    await db.photo.update({ where: { id: p }, data: { deletedAt: new Date() } })
    await expect(submitInspection(engineer, i.id, { confirmedMissing: await allMissing(i.id) })).rejects.toMatchObject({ code: 'red_without_photo' })
  })
  it("needs the confirmed setup and answers 404 for another engineer, whatever roles they hold", async () => {
    const engineer = await user('engineer')
    const i = await createInspection(engineer.id)
    for (const other of [await user('engineer'), await user('engineer', 'admin', 'reviewer')])
      await expect(submitInspection(other, i.id, { confirmedMissing: [] })).rejects.toMatchObject({ status: 404 })
    await db.inspection.update({ where: { id: i.id }, data: { setupConfirmedAt: null } })
    await expect(submitInspection(engineer, i.id, { confirmedMissing: [] })).rejects.toMatchObject({ code: 'setup_required' })
  })
  it('opens the report with a deadline at the end of the next day in Sofia', async () => {
    const { i } = await submitted()
    const report = await db.report.findUniqueOrThrow({ where: { inspectionId: i.id } })
    expect(report.number).toBe(i.number)
    expect(report.dueAt!.getTime()).toBeGreaterThan(Date.now())
    expect((await reportDueAt(new Date('2026-12-26T21:30:00Z'))).toISOString()).toBe('2026-12-27T21:59:59.000Z')
    expect((await reportDueAt(new Date('2026-12-26T22:30:00Z'))).toISOString()).toBe('2026-12-28T21:59:59.000Z')
  })
  it('a late submission does not move the deadline, which counts from the visit', async () => {
    const engineer = await user('engineer')
    const i = await createInspection(engineer.id)
    await db.inspection.update({ where: { id: i.id }, data: { startedAt: new Date('2026-06-01T08:00:00Z') } })
    await submitInspection(engineer, i.id, { confirmedMissing: await allMissing(i.id) })
    expect((await db.report.findUniqueOrThrow({ where: { inspectionId: i.id } })).dueAt!.toISOString()).toBe('2026-06-02T20:59:59.000Z')
  })
})

describe('only an admin approves', () => {
  it('lets an admin approve an inspection of their own', async () => {
    const { engineer: chief, i } = await submitted('admin')
    expect((await reviewQueue(['submitted'])).map((q) => q.id)).toContain(i.id)
    await assertCanOpenReview(chief, i.id)
    await startReview(chief, i.id)
    await saveSummary(chief, i.id, 'Кратко обобщение.', true)
    await approveInspection(chief, i.id)
    expect(await status(i.requestId)).toBe('approved')
  })
  it('refuses everybody else at every step, also with the old reviewer role', async () => {
    const { reviewer, engineer, i } = await inReview()
    await saveSummary(reviewer, i.id, 'Кратко обобщение.', true)
    const old = await user('engineer')
    for (const who of [engineer, old, { ...old, roles: ['engineer' as const, 'reviewer' as const] }]) {
      await expect(assertCanOpenReview(who, i.id)).rejects.toMatchObject({ status: 403 })
      await expect(startReview(who, i.id)).rejects.toMatchObject({ status: 403 })
      await expect(saveSummary(who, i.id, 'Мое.', true)).rejects.toMatchObject({ status: 403 })
      await expect(returnToEngineer(who, i.id, 'Поправете.')).rejects.toMatchObject({ status: 403 })
      await expect(approveInspection(who, i.id)).rejects.toMatchObject({ status: 403 })
    }
    expect(await status(i.requestId)).toBe('in_review')
  })
  it('the database refuses a reviewer who is not an admin', async () => {
    const { engineer, i } = await submitted()
    await expect(db.inspection.update({ where: { id: i.id }, data: { reviewerId: engineer.id } })).rejects.toThrow()
  })
  it('refuses a plain engineer', async () => {
    const { i } = await inReview()
    await expect(approveInspection(await user('engineer'), i.id)).rejects.toMatchObject({ status: 403 })
  })
})

describe('approval', () => {
  it('needs a confirmed summary of up to three sentences', async () => {
    const { reviewer, i } = await inReview()
    await expect(approveInspection(reviewer, i.id)).rejects.toThrow(/Обобщението не е потвърдено/)
    await saveSummary(reviewer, i.id, 'Чернова.', false)
    await expect(approveInspection(reviewer, i.id)).rejects.toThrow(/Обобщението не е потвърдено/)
    await expect(saveSummary(reviewer, i.id, 'Едно. Две. Три. Четири.', true)).rejects.toThrow(/до три изречения/)
    await saveSummary(reviewer, i.id, 'Едно. Две. Три.', true)
    await approveInspection(reviewer, i.id)
    expect(await status(i.requestId)).toBe('approved')
    expect((await versions(i.id)).map((v) => v.reason)).toEqual([null])
    expect(calls.queued).toEqual(['report.pdf'])
    expect((await db.inspection.findUniqueOrThrow({ where: { id: i.id } }))).toMatchObject({ reviewerId: reviewer.id, approvedAt: expect.any(Date) })
  })
  it('refuses red or yellow without a recommendation, and red without a photo or a reason', async () => {
    const { reviewer, i } = await inReview()
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    const f = Object.fromEntries((await findings(i.id)).map((x) => [x.questionKey, x]))
    await updateFinding(reviewer, 'reviewer', i.id, f.labels!.id, { recommendation: '  ' })
    await expect(approveInspection(reviewer, i.id)).rejects.toThrow(/Няма препоръка: „Кръговете/)
    await updateFinding(reviewer, 'reviewer', i.id, f.labels!.id, { recommendation: 'Надпишете кръговете.' })
    await updateFinding(reviewer, 'reviewer', i.id, f.rcd!.id, { photoIds: [] })
    await expect(approveInspection(reviewer, i.id)).rejects.toThrow(/без снимка/)
    await updateFinding(reviewer, 'reviewer', i.id, f.rcd!.id, { noPhotoReason: 'Снимката е неясна.' })
    await approveInspection(reviewer, i.id)
    expect(await status(i.requestId)).toBe('approved')
  })
  it('rolls everything back when the version cannot be made', async () => {
    const { reviewer, i } = await inReview()
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    // A word that the version refuses, written on the device after everything else was checked.
    await answer(i.id, 'general', 'pe', { t: 'not_checked', reason: 'other', detail: 'Няма сертифициран уред' })
    await expect(approveInspection(reviewer, i.id)).rejects.toMatchObject({ code: 'forbidden_word' })
    expect(await versions(i.id)).toEqual([])
    expect((await db.inspection.findUniqueOrThrow({ where: { id: i.id } })).approvedAt).toBeNull()
    expect(await status(i.requestId)).toBe('in_review')
    expect(calls.queued).toEqual([])
  })
  it('happens once when pressed twice', async () => {
    const { reviewer, i } = await inReview()
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    const r = await Promise.allSettled([approveInspection(reviewer, i.id), approveInspection(reviewer, i.id)])
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    expect(await versions(i.id)).toHaveLength(1)
  })
  it('the reviewer changes a level only with a reason, and never the railing', async () => {
    const { reviewer, i } = await inReview()
    const rcd = (await findings(i.id)).find((f) => f.questionKey === 'rcd')!
    await expect(updateFinding(reviewer, 'reviewer', i.id, rcd.id, { severity: 'yellow' })).rejects.toThrow()
    await updateFinding(reviewer, 'reviewer', i.id, rcd.id, { severity: 'yellow', severityReason: 'Виждам защита на снимката.' })
    expect((await findings(i.id)).find((f) => f.id === rcd.id)).toMatchObject({ severity: 'yellow', severityReason: 'Виждам защита на снимката.' })
  })
  it('only the person who took the review decides; another one can take it over', async () => {
    const { reviewer, i } = await inReview()
    const second = await user('admin')
    await expect(saveSummary(second, i.id, 'Кратко.', true)).rejects.toMatchObject({ code: 'not_assigned' })
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    await startReview(second, i.id)
    await expect(approveInspection(reviewer, i.id)).rejects.toMatchObject({ code: 'not_assigned' })
    // A summary confirmed by somebody else has to be confirmed again.
    await expect(approveInspection(second, i.id)).rejects.toThrow(/Обобщението/)
  })
})

describe('return and correction', () => {
  it('returns with a note, opens the inspection for its engineer, and comes back', async () => {
    const { engineer, reviewer, i } = await inReview()
    await expect(returnToEngineer(reviewer, i.id, ' ')).rejects.toThrow()
    await returnToEngineer(reviewer, i.id, 'Снимайте таблото отблизо.')
    expect(await status(i.requestId)).toBe('returned')
    expect((await notified(i.requestId)).at(-1)).toBe('engineer.inspection_returned')
    expect((await db.inspection.findUniqueOrThrow({ where: { id: i.id } })).returnNote).toBe('Снимайте таблото отблизо.')
    await answer(i.id, 'general', 'labels', yes)
    await submitInspection(engineer, i.id, { confirmedMissing: await allMissing(i.id) })
    expect(await status(i.requestId)).toBe('submitted')
    expect((await findings(i.id)).find((f) => f.questionKey === 'labels')!.active).toBe(false)
    expect(await db.report.count({ where: { inspectionId: i.id } })).toBe(1)
  })
  it('reopens after approval with a reason that goes into the new version', async () => {
    const { engineer, reviewer, i } = await inReview()
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    await approveInspection(reviewer, i.id)
    await expect(reopenForCorrection(reviewer, i.id, '')).rejects.toThrow()
    await expect(reopenForCorrection(engineer, i.id, 'Поправка')).rejects.toMatchObject({ status: 403 })
    await expect(reopenForCorrection(reviewer, i.id, 'Гарантираме точна площ.')).rejects.toThrow('Не използваме думите')
    await reopenForCorrection(reviewer, i.id, 'Грешна площ.')
    expect(await status(i.requestId)).toBe('in_review')
    await expect(approveInspection(reviewer, i.id)).rejects.toThrow(/Обобщението/)
    await saveSummary(reviewer, i.id, 'Кратко.', true)
    await approveInspection(reviewer, i.id)
    expect((await versions(i.id)).map((v) => v.reason)).toEqual([null, 'Грешна площ.'])
  })
})

it('staff screens carry no client data, price, fee or request note', async () => {
  const { i } = await submitted()
  const view = await loadInspectionView(i.id)
  const text = JSON.stringify(view)
  expect(text).toContain('вътрешна бележка на инженера')
  expect(text).not.toMatch(/ВЪТРЕШНА|7777|Тест Клиент|\+359|[cC]ents|phone/)
  expect(JSON.stringify(await reviewQueue(['submitted']))).not.toMatch(/ВЪТРЕШНА|7777|Тест Клиент|\+359|[cC]ents|phone/)
})
