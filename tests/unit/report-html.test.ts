import { describe, expect, it } from 'vitest'
import { NOT_A_CERTIFICATE } from '@/domain/labels'
import { buildReport } from '@/domain/report/build'
import { photosOf } from '@/domain/report/view'
import { reportHtml } from '@/server/report/html'
import type { PhotoMap } from '@/server/report/photos'
import { exampleFindings, exampleInput, exampleReport, placeholder } from '../helpers/report-example'
import { leaks } from '../helpers/report-seed'

async function html(over: Parameters<typeof exampleReport>[0] = {}) {
  const s = buildReport(exampleReport(over))
  const photos: PhotoMap = new Map()
  for (const p of photosOf(s)) photos.set(p.id, { jpeg: await placeholder(p.id), width: p.width, height: p.height })
  return reportHtml(s, photos).replace(/base64,[A-Za-z0-9+/=]+/g, 'base64,')
}
const headings = (h: string) => [...h.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1])

describe('report html', () => {
  it('keeps the agreed order of sections', async () => {
    const h = await html()
    expect(headings(h)).toEqual(['Накратко', 'Какво да направите първо', 'Къде са констатациите', 'Констатации и препоръки', 'За сведение', 'По помещения', 'Опис на мебели и уреди', 'Какво е наред', 'Какво не е проверено и защо', 'Какво означават нивата', 'Обхват на доклада', 'Подпис'])
    expect(h).toContain(NOT_A_CERTIFICATE)
    expect(h).toContain('за попълване')
    expect(h).toMatch(/lang="bg"/)
    expect(leaks(h)).toEqual([])
    expect(h).not.toMatch(/сертифициран|гарантираме|патентован/i)
    expect(h).not.toMatch(/(src|href)="https?:/)
  })
  it('lets an endless word break inside a table and leaves ordinary text alone', async () => {
    const input = exampleInput('detailed')
    input.rooms = input.rooms.map((r, n) => (n ? r : { ...r, name: 'К'.repeat(26) }))
    const h = await html({ input })
    expect(h).toContain(`<td>${'К'.repeat(25)}<wbr>К</td>`)
    expect(await html()).not.toContain('<wbr>')
  })
  it('omits empty sections', async () => {
    const input = exampleInput('detailed', { answers: {} })
    input.answers = input.answers.filter((a) => a.questionKey !== 'item')
    expect(headings(await html({ findings: [], input }))).not.toEqual(expect.arrayContaining(['Констатации и препоръки']))
    expect(headings(await html({ findings: [], input }))).not.toContain('Опис на мебели и уреди')
  })
  it('basic is short: one table instead of a card for every room', async () => {
    const [basic, full] = [await html({ input: exampleInput('basic') }), await html()]
    expect(basic).toContain('<th scope="col">Таван</th>')
    expect(basic).not.toContain('Вид настилка')
    expect(full).toContain('Вид настилка')
  })
  it('escapes everything a person typed', async () => {
    const evil = '<script>alert(1)</script><img src=x onerror=1>"\'&'
    const h = await html({ number: `X"\\}</style>${evil}`, summary: evil, engineerName: evil, findings: exampleFindings.map((f) => ({ ...f, title: evil, observed: evil, recommendation: evil })) })
    expect(h).not.toContain('<script')
    expect(h).not.toContain('<img src=x')
    expect(h.match(/<\/style>/g)).toHaveLength(1)
  })
})
