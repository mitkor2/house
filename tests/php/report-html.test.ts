import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOT_A_CERTIFICATE } from '@/domain/labels'
import { buildReport } from '@/domain/report/build'
import type { ReportSnapshot } from '@/domain/report/types'
import { photosOf } from '@/domain/report/view'
import { exampleFindings, exampleInput, exampleReport, placeholder } from '../helpers/report-example'
import { leaks } from '../helpers/report-seed'
import { call } from './bridge'

/** Twin of tests/unit/report-html.test.ts: PHP writes HTML that mPDF understands, and the PDF itself is read back. */
const snapshot = (over: Parameters<typeof exampleReport>[0] = {}): ReportSnapshot => buildReport(exampleReport(over))
const html = async (over: Parameters<typeof exampleReport>[0] = {}) => {
  const s = snapshot(over)
  const photos = photosOf(s).map((p) => [p.id, { width: p.width, height: p.height }] as const)
  return (await call('server/report/html.reportHtml', s, photos.length ? Object.fromEntries(photos) : [])) as string
}
async function pdfText(over: Parameters<typeof exampleReport>[0] = {}) {
  const s = snapshot(over)
  for (const p of photosOf(s)) await call('storage:put', p.storageKey, (await placeholder(p.id)).toString('base64'), 'image/jpeg')
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'hc-report-')), 'r.pdf')
  writeFileSync(f, Buffer.from((await call('pdf', s)) as string, 'base64'))
  return { file: f, text: execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }) }
}
const headings = (h: string) => [...h.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])

describe('report html', () => {
  it('keeps the agreed order of sections', async () => {
    const h = await html()
    expect(headings(h)).toEqual(['Накратко', 'Какво да направите първо', 'Къде са констатациите', 'Констатации и препоръки', 'За сведение', 'По помещения', 'Опис на мебели и уреди', 'Какво е наред', 'Какво не е проверено и защо', 'Какво означават нивата', 'Обхват на доклада', 'Подпис'])
    expect(h).toContain(NOT_A_CERTIFICATE)
    expect(h).toContain('за попълване')
    expect(leaks(h)).toEqual([])
    expect(h).not.toMatch(/сертифициран|гарантираме|патентован/i)
    expect(h).not.toMatch(/(src|href)="https?:/)
  })
  it('omits empty sections', async () => {
    const input = exampleInput('detailed', { answers: {} })
    input.answers = input.answers.filter((a) => a.questionKey !== 'item')
    const found = headings(await html({ findings: [], input }))
    expect(found).not.toContain('Констатации и препоръки')
    expect(found).not.toContain('Опис на мебели и уреди')
    expect(found).toContain('Какво не е проверено и защо')
  })
  it('basic is short: one table instead of a card for every room', async () => {
    const [basic, full] = [await html({ input: exampleInput('basic') }), await html()]
    expect(basic).toMatch(/<th[^>]*>Таван<\/th>/)
    expect(basic).not.toContain('Вид настилка')
    expect(full).toContain('Вид настилка')
  })
  it('escapes everything a person typed', async () => {
    const evil = '<script>alert(1)</script><img src=x onerror=1>"\'&'
    const h = await html({ number: `X"\\}</style>${evil}`, summary: evil, engineerName: evil, findings: exampleFindings.map((f) => ({ ...f, title: evil, observed: evil, recommendation: evil })) })
    expect(h).not.toContain('<script')
    expect(h).not.toContain('<img src=x')
    expect(h).not.toContain('</style>')
  })
})
describe('report pdf', () => {
  it('prints typed text as it is, with every colour next to its word', async () => {
    const typed = 'Ред {nb} {PAGENO} {DATE Y} <b>x</b> <pagebreak /> & "кавички" ✓'
    const { file, text } = await pdfText({ findings: exampleFindings.map((f) => ({ ...f, observed: typed })) })
    expect(text).toContain('{nb} {PAGENO} {DATE Y}')
    expect(text.replace(/\s+/g, ' ')).toContain('<b>x</b>')
    for (const word of ['Червено', 'Жълто', 'Зелено']) expect(text).toContain(word)
    const fonts = execFileSync('pdffonts', [file], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean)
    expect(fonts.length).toBeGreaterThan(1)
    for (const f of fonts) expect(f).toMatch(/CID TrueType\s+Identity-H\s+yes/)
  })
  it('breaks an endless word inside a table and loses nothing', async () => {
    const input = exampleInput('detailed')
    input.rooms = input.rooms.map((r, n) => (n ? r : { ...r, name: 'К'.repeat(60) }))
    const { file } = await pdfText({ input })
    const words = [...execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8' }).matchAll(/xMax="([\d.]+)"[^>]*>(К{3,})</g)]
    expect(words.length).toBeGreaterThan(1)
    // A4 is 595 points wide and the margin is 18 mm.
    for (const w of words) expect(Number(w[1])).toBeLessThan(545)
  })
})
