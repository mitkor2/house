import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType, convertMillimetersToTwip } from 'docx'
import { SEVERITY_MEANING } from '@/domain/labels'
import type { ReportSnapshot } from '@/domain/report/types'
import { byRoom, companyRows, DRAFT_NOTE, facts, firstSteps, GREEN_MEANING, INVENTORY_HEAD, inventoryRow, isShort, NO_FINDINGS, NO_RECOMMENDATION, noteRows, NOTES_INTRO, notCheckedGroups, orToFill, problemWord, reportLabel, reportSubtitle, reportTitle, roomRows, severityWord, surface } from '@/domain/report/view'
import type { PhotoMap } from './photos'

const FONT = 'Manrope BG'
const FILL = { red: 'A83232', yellow: 'E0AE35', green: '3F7D5B' } as const
const INK = { red: 'FFFFFF', yellow: '0B2239', green: 'FFFFFF' } as const
type Cell = string | Paragraph[] | { severity: 'red' | 'yellow' | 'green' }
const WIDTH = convertMillimetersToTwip(174)

const lines = (s: string, o: { bold?: boolean; color?: string } = {}) => s.split('\n').map((text, i) => new TextRun({ text, break: i ? 1 : 0, ...o }))
const para = (s: string, o: { bold?: boolean } = {}) => new Paragraph({ children: lines(s, o), spacing: { after: 100 } })
const labelled = (label: string, s: string) => new Paragraph({ children: [new TextRun({ text: `${label}: `, bold: true, color: '0B2239' }), ...lines(s)], spacing: { after: 80 } })
const heading = (text: string, level: 1 | 2 = 1) => new Paragraph({ text, heading: level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, keepNext: true })
const line = { style: BorderStyle.SINGLE, size: 4, color: 'DCD5CC' }
const none = { style: BorderStyle.NONE, size: 0, color: 'auto' }

function table(rows: Cell[][], widths: number[], head?: string[]) {
  const sum = widths.reduce((a, b) => a + b, 0)
  const col = widths.map((w) => Math.round((WIDTH * w) / sum))
  const cell = (c: Cell, i: number, bold: boolean) => {
    const sev = typeof c === 'object' && !Array.isArray(c) ? c.severity : null
    return new TableCell({
      width: { size: col[i]!, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 80, right: 80 },
      ...(sev ? { shading: { type: ShadingType.CLEAR, fill: FILL[sev], color: 'auto' }, verticalAlign: VerticalAlign.CENTER } : {}),
      children: sev ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: severityWord(sev), bold: true, color: INK[sev] })] })]
        : Array.isArray(c) ? c : [new Paragraph({ children: lines(c as string, bold ? { bold, color: '0B2239' } : {}) })],
    })
  }
  return new Table({
    width: { size: WIDTH, type: WidthType.DXA }, columnWidths: col, layout: TableLayoutType.FIXED,
    borders: { top: line, bottom: line, left: none, right: none, insideHorizontal: line, insideVertical: none },
    rows: [
      ...(head ? [new TableRow({ tableHeader: true, cantSplit: true, children: head.map((h, i) => cell(h, i, true)) })] : []),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, !head && i === 0)) })),
    ],
  })
}
function image(photos: PhotoMap, p: { id: string; caption: string | null }, maxW: number, maxH: number): Paragraph[] {
  const img = photos.get(p.id)
  if (!img) throw new Error(`photo ${p.id} was not loaded`)
  const k = Math.min(maxW / img.width, maxH / img.height)
  return [
    new Paragraph({ keepNext: !!p.caption, children: [new ImageRun({ type: 'jpg', data: img.jpeg, transformation: { width: Math.round(img.width * k), height: Math.round(img.height * k) }, altText: { name: 'photo', title: p.caption ?? 'Снимка', description: p.caption ?? 'Снимка' } })] }),
    ...(p.caption ? [new Paragraph({ children: [new TextRun({ text: p.caption, size: 16 })] })] : []),
  ]
}

/** Editable copy for the team, built from the same frozen snapshot. Clients get the PDF only. */
export async function reportDocx(s: ReportSnapshot, photos: PhotoMap, draft = false): Promise<Buffer> {
  const file = (f: string) => readFileSync(path.resolve('brand', f))
  const gap = () => new Paragraph({ children: [], spacing: { after: 60 } })
  const unchecked = notCheckedGroups(s)
  const steps = firstSteps(s)
  const severities = ['red', 'yellow', 'green'] as const
  const children: (Paragraph | Table)[] = [
    ...(draft ? [new Paragraph({ children: [new TextRun({ text: `${DRAFT_NOTE}.`, bold: true, size: 28, color: FILL.red })], spacing: { after: 160 } })] : []),
    new Paragraph({ children: [new ImageRun({ type: 'png', data: file('logo.png'), transformation: { width: 155, height: 64 }, altText: { name: 'logo', title: 'House Check', description: 'House Check' } })], spacing: { after: 200 } }),
    new Paragraph({ text: reportTitle, heading: HeadingLevel.TITLE }), para(reportSubtitle(s)),
    table(facts(s), [27, 73]),
    heading('Накратко'), table(severities.map((k) => [{ severity: k }, String(s.counts[k])]), [20, 80]), gap(),
    ...(s.findings.length ? [] : [para(NO_FINDINGS)]),
    ...(s.summary ? [para(s.summary)] : []),
    ...(steps.length ? [heading('Какво да направите първо'), table(steps.map((g) => [g.due, g.findings.map((f) => labelled(`${f.number}. ${f.title} (${f.room})`, f.recommendation))]), [27, 73])] : []),
    ...(s.findings.length ? [
      heading('Къде са констатациите'),
      // Points cannot be drawn over a picture in Word; the PDF carries the numbered plan.
      ...(s.plan ? image(photos, { id: s.plan.photo.id, caption: 'Точките по номера са в PDF доклада.' }, 640, 420) : []),
      table(byRoom(s.findings).flatMap((g) => g.rows.map((f): Cell[] => [g.room, `${f.number}. ${f.title}`, { severity: f.severity }])), [28, 56, 16], ['Помещение', 'Констатация', 'Ниво']),
      heading('Констатации и препоръки'),
      table(s.findings.map((f): Cell[] => [
        f.photos.length ? f.photos.flatMap((p) => image(photos, p, 190, 210)) : '–',
        [
          new Paragraph({ children: [new TextRun({ text: `${f.number}. ${f.title}`, bold: true, size: 22, color: '0B2239' })] }),
          new Paragraph({ children: [new TextRun({ text: f.room, color: '80592F' })], spacing: { after: 80 } }),
          para(f.observed), ...(f.measurement ? [labelled('Измерено', f.measurement)] : []), ...(f.norm ? [labelled('Норма', f.norm)] : []),
          labelled('Препоръка', f.recommendation || NO_RECOMMENDATION), ...(f.specialist ? [labelled('Специалист', f.specialist)] : []),
        ],
        { severity: f.severity },
      ]), [32, 53, 15]),
    ] : []),
    ...(s.notes.length ? [heading('За сведение'), para(NOTES_INTRO), table(noteRows(s), [30, 70], ['Помещение', 'Отбелязано'])] : []),
    ...(s.rooms.length ? [heading('По помещения'), ...(isShort(s)
      ? [table(s.rooms.filter((r) => r.dimensions || r.surfaces.length).map((r) => [r.name, r.dimensions ?? '–', r.area ?? '–', surface(r, 'Стени'), surface(r, 'Таван'), surface(r, 'Под')]), [22, 24, 13, 13, 14, 14], ['Помещение', 'Размери', 'Площ', 'Стени', 'Таван', 'Под'])]
      : s.rooms.flatMap((r) => [heading(r.name, 2), ...(roomRows(r).length ? [table(roomRows(r), [35, 65])] : []), ...(r.conclusion ? [gap(), labelled('Извод', r.conclusion)] : [])]))] : []),
    ...(s.measurements.length ? [heading('Измервания с уред'), table(s.measurements.map((m) => [m.room, m.device || '–', m.place || '–', m.value || '–', problemWord(m.problem), m.photo ? image(photos, { ...m.photo, caption: null }, 110, 110) : '–']), [18, 17, 18, 15, 12, 20], ['Помещение', 'Уред', 'Място', 'Показание', 'Показва проблем', 'Снимка'])] : []),
    ...(s.inventory.length ? [heading('Опис на мебели и уреди'), table(s.inventory.map(inventoryRow), [14, 16, 8, 14, 18, 14, 16], INVENTORY_HEAD)] : []),
    ...(s.ok.length ? [heading('Какво е наред'), table(s.ok.map((o) => [o.room, o.items.join('; ')]), [25, 75], ['Помещение', 'Проверено и отбелязано като добро'])] : []),
    ...(unchecked.length || s.outOfScope.length ? [heading('Какво не е проверено и защо'),
      ...(unchecked.length ? [table(unchecked.flatMap((g) => g.reasons.map((r) => [g.room, r.items.join('; '), r.reason])), [25, 48, 27], ['Помещение', 'Непроверено', 'Причина']), gap()] : []),
      ...s.outOfScope.map((t) => new Paragraph({ children: lines(t), bullet: { level: 0 } }))] : []),
    heading('Какво означават нивата'), table(severities.map((k) => [{ severity: k }, `${SEVERITY_MEANING[k]}${k === 'green' ? ` ${GREEN_MEANING}` : ''}`]), [16, 84]),
    heading('Обхват на доклада'), ...(s.texts.scope ? [para(s.texts.scope)] : []), para(s.texts.disclaimer, { bold: true }),
    heading('Подпис'), para(`Извършил огледа: ${orToFill(s.engineerName)}, инженер        Подпис: ______________________`), para(`Одобрил доклада: ${orToFill(s.reviewerName)}        Подпис: ______________________`),
    heading('Данни на фирмата', 2), table(companyRows(s), [27, 73]),
  ]
  const doc = new Document({
    creator: 'House Check', title: `${reportTitle} ${reportLabel(s)}`,
    fonts: [{ name: FONT, data: file('ManropeBG-Regular.ttf') }],
    styles: {
      default: {
        document: { run: { font: FONT, size: 20, color: '3B4A5A', language: { value: 'bg-BG' } } },
        title: { run: { font: FONT, size: 44, bold: true, color: '0B2239' } },
        heading1: { run: { font: FONT, size: 28, bold: true, color: '0B2239' }, paragraph: { spacing: { before: 360, after: 120 } } },
        heading2: { run: { font: FONT, size: 22, bold: true, color: '0B2239' }, paragraph: { spacing: { before: 200, after: 80 } } },
      },
    },
    sections: [{
      properties: { page: { size: { width: convertMillimetersToTwip(210), height: convertMillimetersToTwip(297) }, margin: { top: 900, bottom: 1000, left: convertMillimetersToTwip(18), right: convertMillimetersToTwip(18) } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ size: 16, children: [`Доклад ${reportLabel(s)}${draft ? `. ${DRAFT_NOTE}` : ''}   |   housecheck.bg   |   страница `, PageNumber.CURRENT, ' от ', PageNumber.TOTAL_PAGES] })] })] }) },
      children,
    }],
  })
  return Packer.toBuffer(doc)
}
