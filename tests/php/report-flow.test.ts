import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { ReportSnapshot } from '@/domain/report/types'
import { canonicalJson } from '@/domain/report/build'

import { createSession } from '@/server/auth/session'
import { db } from '@/server/db'
import { hashToken, sha256 } from '@/server/crypto'
import { extendLink, listReports, reportDetail, revokeLink, sendReport } from '@/server/report/admin'
import { resendReport } from '@/server/report/deliver'
import { createReportLink, listShares, openReportLink } from '@/server/report/links'
import { renderReportPdf } from '@/server/report/pdf-job'
import { createShare, revokeShare } from '@/server/report/share'
import { loadDraft } from '@/server/report/snapshot'
import { createReportVersion } from '@/server/report/version'
import { approveInspection, reopenForCorrection, saveSummary } from '@/server/review'
import { setSetting } from '@/server/settings'
import { storage } from '@/server/storage'
import { transition } from '@/server/workflow/transition'
import { GET as download } from '@/app/admin/reports/[inspectionId]/v/[version]/[format]/route'
import { GET as draftFile } from '@/app/admin/reports/[inspectionId]/draft/[format]/route'
import { draftPage, versionPage } from '@/server/pages/reports'
import { createUser } from '../helpers/factory'
import { leaks, seedReportInspection } from '../helpers/report-seed'
import { browser, call } from './bridge'

/** Twin of tests/integration/report-flow.test.ts: approving, correcting and sending go through the real PHP functions, and messages are read from message_log. */
afterAll(() => db.$disconnect())
type Seed = Awaited<ReturnType<typeof seedReportInspection>>
const actor = (s: Seed) => ({ id: s.reviewer.id, roles: ['admin' as const] })
const newest = async (s: Seed) => { const v = await db.reportVersion.findFirstOrThrow({ where: { report: { inspectionId: s.inspectionId } }, orderBy: { version: 'desc' } }); return { reportVersionId: v.id, version: v.version } }
const approve = async (s: Seed) => { await approveInspection(actor(s), s.inspectionId); return newest(s) }
const make = (s: Seed, reason: string | null = null) => createReportVersion(db, { inspectionId: s.inspectionId, approvedById: s.reviewer.id, reason })
const reopen = async (s: Seed, reason = 'поправка', summary = 'Поправено обобщение.') => { await reopenForCorrection(actor(s), s.inspectionId, reason); await saveSummary(actor(s), s.inspectionId, summary, true) }
/** Versions whose message to the client was written, oldest first. */
const events = async (s: Seed) => (await db.messageLog.findMany({ where: { requestId: s.request.id, template: 'client.report_ready' }, orderBy: { createdAt: 'asc' } })).map((m) => m.dedupeKey?.split(':')[1] ?? null)
const status = async (s: Seed) => (await db.request.findUniqueOrThrow({ where: { id: s.request.id } })).status
const reportOf = (s: Seed) => db.report.findUniqueOrThrow({ where: { inspectionId: s.inspectionId } })
const clientToken = async (s: Seed) => (await createReportLink(db, { reportId: (await reportOf(s)).id, kind: 'client' })).url.split('/r/')[1]!
const file = (name: string, data: Buffer) => { const f = path.join(mkdtempSync(path.join(tmpdir(), 'hc-report-')), name); writeFileSync(f, data); return f }
const signIn = async (id: string) => { await db.user.update({ where: { id }, data: { totpEnabledAt: new Date() } }); browser.cookies = {}; await createSession(id, true) }
const adminUser = async () => ({ ...(await createUser('admin')), roles: ['admin' as const] })

describe('report versions', () => {
  it('freezes a client-safe snapshot whose hash survives the database', async () => {
    const s = await seedReportInspection()
    const { reportVersionId, version } = await approve(s)
    expect(version).toBe(1)
    const row = await db.reportVersion.findUniqueOrThrow({ where: { id: reportVersionId } })
    expect(sha256(canonicalJson(row.snapshot))).toBe(row.snapshotSha)
    expect(leaks(JSON.stringify(row.snapshot))).toEqual([])
    const snap = row.snapshot as unknown as ReportSnapshot
    expect(snap.reviewerName).toBe('Рая Образцова')
    expect(JSON.stringify(snap)).not.toContain('Клиент Измислен')
    await expect(db.reportVersion.update({ where: { id: reportVersionId }, data: { reason: 'x' } })).rejects.toThrow()
    await expect(db.reportVersion.delete({ where: { id: reportVersionId } })).rejects.toThrow()
    // Later edits do not touch what was approved.
    await db.inspection.update({ where: { id: s.inspectionId }, data: { summary: 'Друго.' } })
    expect((await db.reportVersion.findUniqueOrThrow({ where: { id: reportVersionId } })).snapshotSha).toBe(row.snapshotSha)
  })
  it('refuses a word the company never uses, wherever the device wrote it (D37)', async () => {
    const s = await seedReportInspection()
    await db.answer.updateMany({ where: { inspectionId: s.inspectionId, scope: 'general', questionKey: 'pe' }, data: { value: { t: 'not_checked', reason: 'other', detail: 'Няма сертифициран уред' } } })
    await expect(make(s)).rejects.toMatchObject({ code: 'forbidden_word', message: expect.stringContaining('Няма сертифициран уред') })
    await db.answer.updateMany({ where: { inspectionId: s.inspectionId, scope: 'general', questionKey: 'pe' }, data: { value: { t: 'not_checked', reason: 'no_device' } } })
    await db.finding.updateMany({ where: { inspectionId: s.inspectionId, severity: 'red' }, data: { observed: 'Гарантираме, че парапетът е нисък.' } })
    await expect(make(s)).rejects.toMatchObject({ code: 'forbidden_word' })
    expect(await status(s)).toBe('in_review')
  })
  it('refuses a missing summary, a missing recommendation and a report not under review', async () => {
    const s = await seedReportInspection()
    await db.inspection.update({ where: { id: s.inspectionId }, data: { summaryConfirmedAt: null } })
    await expect(make(s)).rejects.toMatchObject({ code: 'summary_required' })
    await db.inspection.update({ where: { id: s.inspectionId }, data: { summaryConfirmedAt: new Date() } })
    await db.finding.updateMany({ where: { inspectionId: s.inspectionId, severity: 'red' }, data: { recommendation: ' ' } })
    await expect(make(s)).rejects.toMatchObject({ code: 'recommendation_required' })
    const early = await seedReportInspection({ status: 'submitted' })
    await expect(make(early)).rejects.toMatchObject({ code: 'not_allowed' })
    expect(await db.report.count({ where: { inspectionId: { in: [s.inspectionId, early.inspectionId] } } })).toBe(0)
  })
})

describe('pdf job and sending', () => {
  it('renders once, sends once, and prints page numbers and no internal data', async () => {
    const s = await seedReportInspection()
    const { reportVersionId } = await approve(s)
    await renderReportPdf(reportVersionId)
    const row = await db.reportVersion.findUniqueOrThrow({ where: { id: reportVersionId } })
    const pdf = await storage().get(row.pdfKey!)
    expect(sha256(pdf)).toBe(row.pdfSha)
    expect(await status(s)).toBe('sent')
    expect(await events(s)).toEqual([reportVersionId])
    expect(await db.messageLog.count({ where: { requestId: s.request.id, recipient: (await db.client.findUniqueOrThrow({ where: { id: s.request.clientId } })).email! } })).toBe(1)
    await renderReportPdf(reportVersionId)
    expect(await events(s)).toHaveLength(1)
    expect((await db.reportVersion.findUniqueOrThrow({ where: { id: reportVersionId } })).pdfKey).toBe(row.pdfKey)

    const f = file('r.pdf', pdf)
    const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f], { encoding: 'utf8' }))![1])
    const text = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' })
    const byPage = text.split('\f').slice(0, pages)
    byPage.forEach((p, i) => {
      expect(p).toContain(`страница ${i + 1} от ${pages}`)
      expect(p).toContain(`Доклад № ${s.request.number}`)
      expect(p).toContain('housecheck.bg')
    })
    expect(text).toContain('Той не е')
    expect(text).not.toContain('Спалня 3')
    expect(leaks(text)).toEqual([])
    expect(leaks(pdf.toString('latin1'))).toEqual([])
    expect(execFileSync('pdffonts', [f], { encoding: 'utf8' })).toMatch(/Manrope\S+\s+CID TrueType\s+Identity-H\s+yes/)
    expect(execFileSync('pdffonts', [f], { encoding: 'utf8' })).not.toMatch(/Identity-H\s+no|Type 1\s/)
  })
  it('gives a draft in every phase before the approval, marked on every page, and the frozen version after it', async () => {
    const s = await seedReportInspection()
    await db.finding.updateMany({ where: { inspectionId: s.inspectionId, severity: 'red' }, data: { recommendation: '' } })
    await signIn(s.reviewer.id)
    const get = (format: string, inspectionId = s.inspectionId) => draftFile(new Request('http://localhost/x'), { params: Promise.resolve({ inspectionId, format }) })
    for (const phase of ['in_progress', 'submitted', 'returned', 'in_review'] as const) {
      await db.request.update({ where: { id: s.request.id }, data: { status: phase } })
      expect((await get('docx')).status, phase).toBe(200)
      expect((await draftPage(s.inspectionId)).canDownload, phase).toBe(true)
    }
    const r = await get('pdf')
    expect(r.headers.get('content-type')).toBe('application/pdf')
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename*=UTF-8''${encodeURIComponent(`House-Check-${s.request.number}-чернова.pdf`)}`)
    const f = file('d.pdf', Buffer.from(await r.arrayBuffer()))
    const pages = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).split('\f').slice(0, -1)
    expect(pages.length).toBeGreaterThan(1)
    for (const p of pages) expect(p).toContain('Чернова, не е одобрена')
    expect(pages.join('')).toContain('липсва препоръка')
    // Nobody has approved it yet, so nobody is named as the one who did.
    expect(pages.join('')).not.toContain('Рая Образцова')
    expect(leaks(pages.join(''))).toEqual([])
    const xml = execFileSync('unzip', ['-p', file('d.docx', Buffer.from(await (await get('docx')).arrayBuffer())), 'word/document.xml', 'word/footer1.xml'], { encoding: 'utf8', maxBuffer: 1e8 })
    expect(xml.match(/Чернова, не е одобрена/g)).toHaveLength(2)
    expect(leaks(xml)).toEqual([])
    expect((await get('exe')).status).toBe(404)
    await signIn((await createUser('engineer')).id)
    expect((await get('pdf')).status).toBe(404)

    await db.finding.updateMany({ where: { inspectionId: s.inspectionId, severity: 'red' }, data: { recommendation: 'Нов парапет.' } })
    await approve(s)
    await signIn(s.reviewer.id)
    expect((await get('pdf')).status).toBe(409)
    expect((await draftPage(s.inspectionId)).canDownload).toBe(false)
    const v = (await versionPage(s.inspectionId, '1'))!
    expect(v).toMatchObject({ pdfReady: false, report: { version: 1, reviewerName: 'Рая Образцова' } })
    expect(JSON.stringify(v.report)).not.toContain('storageKey')
    for (const [id, n] of [[s.inspectionId, '2'], [s.inspectionId, 'x'], ['x', '1']] as const) expect(await versionPage(id, n)).toBeNull()
  })
  it('makes a Word copy without internal data', async () => {
    const s = await seedReportInspection()
    await approve(s)
    await signIn(s.reviewer.id)
    const get = (version: string, format: string, inspectionId = s.inspectionId) => download(new Request('http://localhost/x'), { params: Promise.resolve({ inspectionId, version, format }) })
    const r = await get('1', 'docx')
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename*=UTF-8''House-Check-${s.request.number}.docx`)
    const f = file('r.docx', Buffer.from(await r.arrayBuffer()))
    expect((await get('1', 'pdf')).status).toBe(409)
    for (const [v, x] of [['2', 'docx'], ['1', 'exe'], ['1x', 'pdf']] as const) expect((await get(v, x)).status).toBe(404)
    await signIn((await createUser('engineer')).id)
    expect((await get('1', 'docx')).status).toBe(404)
    const xml = execFileSync('unzip', ['-p', f, 'word/document.xml', 'word/footer1.xml', 'docProps/core.xml'], { encoding: 'utf8', maxBuffer: 1e8 })
    expect(xml).toContain('Нисък парапет')
    expect(xml).toContain('Той не е конструктивно становище или сертификат.')
    expect(leaks(xml)).toEqual([])
  })
  it('waits for an e-mail, then the admin sends', async () => {
    const s = await seedReportInspection({ email: null })
    const { reportVersionId } = await approve(s)
    await renderReportPdf(reportVersionId)
    expect(await status(s)).toBe('approved')
    expect(await events(s)).toEqual([])
    const token = await clientToken(s)
    expect(await openReportLink(token)).toBeNull()
    const admin = await adminUser()
    await expect(sendReport(admin, s.inspectionId, null)).rejects.toMatchObject({ code: 'email_required' })
    await sendReport(admin, s.inspectionId, 'nov@test.invalid')
    expect(await status(s)).toBe('sent')
    expect(await events(s)).toHaveLength(1)
    expect((await openReportLink(token))?.version.version).toBe(1)
    await expect(sendReport(admin, s.inspectionId, null)).rejects.toMatchObject({ code: 'not_allowed' })
    await resendReport((await reportOf(s)).id, admin.id)
    // An unsent message is not written twice; a sent one is, because a person asked for it.
    expect(await events(s)).toHaveLength(1)
    await db.messageLog.updateMany({ where: { requestId: s.request.id }, data: { status: 'sent' } })
    await resendReport((await reportOf(s)).id, admin.id)
    expect(await events(s)).toHaveLength(2)
  })
  it('a correction is a new version with a reason; the client sees it only after sending', async () => {
    const s = await seedReportInspection()
    await renderReportPdf((await approve(s)).reportVersionId)
    const token = await clientToken(s)
    await reopen(s, 'Поправен размер.')
    expect((await openReportLink(token))?.version.version).toBe(1)
    await expect(make(s)).rejects.toMatchObject({ code: 'reason_required' })
    expect(await status(s)).toBe('in_review')
    const v2 = await approve(s)
    expect(v2.version).toBe(2)
    expect((await openReportLink(token))?.version.version).toBe(1)
    await renderReportPdf(v2.reportVersionId)
    const seen = await openReportLink(token)
    expect(seen?.version.version).toBe(2)
    expect(seen?.version.snapshot).toMatchObject({ summary: 'Поправено обобщение.', versionReason: 'Поправен размер.' })
    const versions = (await reportDetail(s.inspectionId))!.report!.versions
    expect(versions.map((v) => [v.version, !!v.pdfKey])).toEqual([[2, true], [1, true]])
  })
  it('a report the client already has cannot be cancelled while it is being corrected', async () => {
    const s = await seedReportInspection()
    const cancel = async () => transition(db, { requestId: s.request.id, to: 'cancelled', actor: await adminUser(), note: 'x' })
    await renderReportPdf((await approve(s)).reportVersionId)
    await reopen(s)
    await expect(cancel()).rejects.toMatchObject({ code: 'not_allowed' })
    expect(await status(s)).toBe('in_review')
  })
  it('an older version that finishes late is stored but not sent', async () => {
    const s = await seedReportInspection()
    const v1 = await approve(s)
    await reopen(s)
    const v2 = await approve(s)
    await renderReportPdf(v1.reportVersionId)
    expect(await events(s)).toEqual([])
    expect(await status(s)).toBe('approved')
    await renderReportPdf(v2.reportVersionId)
    expect(await events(s)).toEqual([v2.reportVersionId])
  })
})

describe('links', () => {
  it('stores only the hash and gives one answer for wrong, revoked, expired and unsent', async () => {
    const s = await seedReportInspection()
    const { reportVersionId } = await approve(s)
    await setSetting('reportLinkDays', 30)
    const token = await clientToken(s)
    await setSetting('reportLinkDays', 365)
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    const link = await db.reportLink.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })
    expect(JSON.stringify(link)).not.toContain(token)
    expect(Math.round((link.expiresAt!.getTime() - Date.now()) / 86_400_000)).toBe(30)
    expect(await openReportLink(token)).toBeNull()
    await renderReportPdf(reportVersionId)
    const opened = await openReportLink(token)
    expect(opened?.kind).toBe('client')
    expect(leaks(JSON.stringify(opened))).toEqual([])
    expect((await db.reportLink.findUniqueOrThrow({ where: { id: link.id } })).openedAt).not.toBeNull()

    for (const bad of ['', 'x', `${token.slice(0, 42)}${token.endsWith('A') ? 'Q' : 'A'}`, `${token}A`, link.tokenHash]) expect(await openReportLink(bad)).toBeNull()
    await db.reportLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect(await openReportLink(token)).toBeNull()
    const admin = await adminUser()
    await extendLink(admin.id, link.id)
    expect(await openReportLink(token)).not.toBeNull()
    await revokeLink(admin.id, link.id)
    expect(await openReportLink(token)).toBeNull()
    await expect(extendLink(admin.id, link.id)).rejects.toMatchObject({ status: 404 })
  })
  it('only the client shares and withdraws; a share link cannot make, see or stop links', async () => {
    const [s, other] = [await seedReportInspection(), await seedReportInspection()]
    for (const x of [s, other]) await renderReportPdf((await approve(x)).reportVersionId)
    const token = await clientToken(s)
    const share = await createShare(token, '  брокер ')
    const shareToken = share.url.split('/r/')[1]!
    expect(shareToken).not.toBe(token)
    expect((await openReportLink(shareToken))?.kind).toBe('share')
    await expect(createShare(shareToken, 'x')).rejects.toMatchObject({ status: 404 })
    await expect(revokeShare(shareToken, share.linkId)).rejects.toMatchObject({ status: 404 })
    const own = await db.reportLink.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })
    await expect(revokeShare(token, own.id)).rejects.toMatchObject({ status: 404 })
    await expect(revokeShare(await clientToken(other), share.linkId)).rejects.toMatchObject({ status: 404 })
    expect((await listShares(own.reportId)).map((l) => l.label)).toEqual(['брокер'])
    const admin = await adminUser()
    const soon = new Date(Date.now() + 3600_000)
    await db.reportLink.update({ where: { id: own.id }, data: { expiresAt: soon } })
    await extendLink(admin.id, share.linkId)
    expect((await openReportLink(shareToken))?.expiresAt).toEqual(soon)
    await revokeShare(token, share.linkId)
    expect(await openReportLink(shareToken)).toBeNull()
    expect(await openReportLink(token)).not.toBeNull()
  })
})

describe('staff lists', () => {
  it('draft shows the next version and never leaks; overdue lights up', async () => {
    const late = await seedReportInspection({ status: 'submitted', startedAt: new Date(Date.now() - 5 * 86_400_000) })
    const fresh = await seedReportInspection({ status: 'submitted', startedAt: new Date() })
    const draft = await loadDraft(late.inspectionId)
    expect(draft.version).toBe(1)
    expect(leaks(JSON.stringify(draft))).toEqual([])
    const rows = await listReports('review')
    expect(rows.find((r) => r.inspectionId === late.inspectionId)?.overdue).toBe(true)
    expect(rows.find((r) => r.inspectionId === fresh.inspectionId)?.overdue).toBe(false)
  })
})

describe('what a page sends to the browser', () => {
  const open = async (url: string) => {
    const r = (await call('http', 'GET', url, {}, {}, '')) as { status: number; headers: Record<string, string>; body: string }
    return { status: r.status, headers: r.headers, html: Buffer.from(r.body, 'base64').toString() }
  }
  it('the client gets the report, its own share links and nothing internal', async () => {
    const s = await seedReportInspection()
    await renderReportPdf((await approve(s)).reportVersionId)
    const token = await clientToken(s)
    const share = (await createShare(token, 'Банка')).url.split('/r/')[1]!
    browser.cookies = {}
    const [mine, shared] = [await open(`/r/${token}`), await open(`/r/${share}`)]
    for (const p of [mine, shared]) {
      expect(p.status).toBe(200)
      expect(p.html).toContain('Нисък парапет')
      expect(leaks(p.html)).toEqual([])
      expect(p.html).not.toMatch(/test\/|reports\/|pdfKey|storageKey|snapshotSha|[cC]ents|Клиент Измислен/)
    }
    expect(mine.html).toContain('Банка')
    expect(shared.html).not.toContain('Банка')
    // Pictures: only the ones printed in the report, through a short-lived address.
    const id = s.example.findings.flatMap((f) => f.photoIds)[0]!
    expect((await open(`/r/${token}/photo/${id}`)).headers.Location).toMatch(/^\/api\/files\?.*sig=/)
    expect((await open(`/r/${token}/photo/${s.inspectionId}`)).status).toBe(404)
    expect((await open(`/r/${'x'.repeat(43)}/photo/${id}`)).status).toBe(404)
    expect((await open(`/r/${token}/pdf`)).headers.Location).toContain(encodeURIComponent(`House-Check-${s.request.number}.pdf`))
    expect((await open('/r/wrong')).status).toBe(404)
  })
  it('the engineer of the inspection may open the draft but not the review; a stranger opens neither', async () => {
    const s = await seedReportInspection()
    const urls = [`/admin/reports/${s.inspectionId}/preview`, `/review/${s.inspectionId}`]
    const statuses = async () => [(await open(urls[0]!)).status, (await open(urls[1]!)).status]
    await db.role.create({ data: { userId: s.engineer.id, role: 'reviewer' } })
    await signIn(s.engineer.id)
    expect((await statuses())[0]).toBe(200)
    expect((await open(urls[1]!)).status).not.toBe(200)
    await signIn(s.reviewer.id)
    expect(await statuses()).toEqual([200, 200])
    for (const u of urls) expect((await open(u)).html).not.toMatch(/7777|reportKey|test\/[\w-]+-ORIGINAL|Клиент Измислен/)
    await signIn((await createUser('engineer')).id)
    expect((await open(urls[0]!)).status).toBe(404)
  })
})
