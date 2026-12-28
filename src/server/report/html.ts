import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { SEVERITY_MEANING } from '@/domain/labels'
import type { ReportFinding, ReportSnapshot } from '@/domain/report/types'
import {
  byRoom, companyRows, DRAFT_NOTE, facts, firstSteps, GREEN_MEANING, INVENTORY_HEAD, inventoryRow, isShort, NO_FINDINGS, NO_RECOMMENDATION, noteRows, NOTES_INTRO, notCheckedGroups, orToFill, problemWord, reportLabel, reportSubtitle, reportTitle, roomRows, severityWord, surface,
} from '@/domain/report/view'
import type { PhotoMap } from './photos'

class Safe { constructor(readonly s: string) {} }
type Part = string | number | null | false | undefined | Safe | Part[]
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!)
const render = (p: Part): string => (p instanceof Safe ? p.s : Array.isArray(p) ? p.map(render).join('') : p == null || p === false ? '' : escapeHtml(String(p)))
/** Everything interpolated is escaped unless it was built by html`` itself. */
const html = (t: TemplateStringsArray, ...v: Part[]) => new Safe(t.reduce((a, s, i) => a + s + (i < v.length ? render(v[i]) : ''), ''))

const asset = (f: string) => readFileSync(path.resolve('brand', f)).toString('base64')
let cached: { fonts: string; logo: string } | undefined
const brand = () =>
  (cached ??= {
    fonts: ([['Regular', 400], ['SemiBold', 600], ['Bold', 700]] as const).map(([n, w]) => `@font-face{font-family:Manrope;font-weight:${w};src:url(data:font/ttf;base64,${asset(`ManropeBG-${n}.ttf`)})}`).join(''),
    logo: `data:image/png;base64,${asset('logo.png')}`,
  })
/** Text inside a CSS string: everything unusual becomes a code point escape. */
const cssString = (s: string) => `"${s.replace(/[^\p{L}\p{N} .,-]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`

const CSS = `
*{box-sizing:border-box}
html{font-family:Manrope;font-size:10pt;line-height:1.5;color:#3B4A5A;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;overflow-wrap:break-word}
h1,h2,h3{color:#0B2239;font-weight:700;line-height:1.25;break-after:avoid;margin:0}
h1{font-size:23pt}h2{font-size:14.5pt;margin:9mm 0 3mm}h3{font-size:11pt;margin:5mm 0 1.5mm}
p{margin:0 0 2mm;orphans:3;widows:3}.pre{white-space:pre-line}b,strong{color:#0B2239;font-weight:600}
.logo{height:17mm;display:block;margin-bottom:9mm}.sub{color:#80592F;font-size:11.5pt;margin:1.5mm 0 6mm}
.ruler{height:3.2mm;margin:0 0 6mm;border-top:.3mm solid #A97C50;background:repeating-linear-gradient(90deg,#A97C50 0 .25mm,transparent .25mm 10mm) top/100% 3mm no-repeat,repeating-linear-gradient(90deg,#A97C50 0 .25mm,transparent .25mm 2mm) top/100% 1.5mm no-repeat}
table{width:100%;border-collapse:collapse}td,th{padding:1.8mm 2mm;text-align:left;vertical-align:top;border-bottom:.25mm solid #DCD5CC}
thead{display:table-header-group}thead th{color:#0B2239;font-weight:600;border-bottom:.4mm solid #0B2239;font-size:9pt}tr{break-inside:avoid}.steps tr{break-inside:auto}.steps p{break-inside:avoid}
.kv th{width:46mm;color:#0B2239;font-weight:600}.kv tr:first-child>*{border-top:.25mm solid #DCD5CC}.w td:first-child,.w th:first-child{width:38mm}td,th,.pre,h3,p{overflow-wrap:anywhere}.w td,.w th,.inv td,.inv th{overflow-wrap:break-word}.small td,.small th{font-size:9pt;padding:1.4mm 1.6mm}
.tiles{display:flex;break-inside:avoid;margin-bottom:4mm}.tile{flex:1;text-align:center;padding:3mm;font-weight:600}.tile b{display:block;font-size:20pt;line-height:1.2;color:inherit}
.red{background:#A83232;color:#fff}.yellow{background:#E0AE35;color:#0B2239}.green{background:#3F7D5B;color:#fff}
.word{display:inline-block;padding:.3mm 2.4mm;border-radius:.8mm;font-weight:600;font-size:8.5pt;white-space:nowrap}
.finding{break-inside:avoid;border-top:.25mm solid #DCD5CC;padding:3mm 0}.finding:last-of-type{border-bottom:.25mm solid #DCD5CC}
.head{display:flex;gap:4.5mm;break-inside:avoid}.pic{width:56mm;flex:none}.txt{flex:1;min-width:0}.band{width:22mm;flex:none;display:flex;justify-content:center;padding-top:3mm;font-weight:600;font-size:9.5pt}
.txt h3{margin:0 0 .5mm}.where{color:#80592F;font-size:9pt;margin-bottom:1.5mm}.txt p:last-child{margin-bottom:0}
figure{margin:0;break-inside:avoid}figure img{display:block}figcaption{font-size:8pt;line-height:1.35;margin-top:1mm}
.more{display:flex;flex-wrap:wrap;gap:4mm;margin-top:3mm}
.plan{position:relative;break-inside:avoid;margin:0 auto 3mm;border:.25mm solid #DCD5CC}.plan img{width:100%;height:100%;display:block}
.dot{position:absolute;width:6.4mm;height:6.4mm;margin:-3.2mm 0 0 -3.2mm;border-radius:50%;border:.5mm solid #fff;text-align:center;line-height:5.4mm;font-weight:700;font-size:8.5pt}
.room{break-inside:avoid}.dl{display:grid;grid-template-columns:1fr 1fr;column-gap:8mm;font-size:9pt;border-top:.25mm solid #DCD5CC}.dl>div{display:flex;gap:3mm;border-bottom:.25mm solid #DCD5CC;padding:1.2mm 0;break-inside:avoid;overflow-wrap:anywhere}.dl>.wide{grid-column:1/-1}.dl b{width:38mm;flex:none}.dl span{flex:1;min-width:0;white-space:pre-line}ul{margin:0;padding-left:4.5mm}li{margin:0 0 1mm;break-inside:avoid}
.keep{break-inside:avoid}.sign{display:flex;gap:10mm;margin-top:7mm;break-inside:avoid}.sign>div{flex:1}.line{border-bottom:.25mm solid #3B4A5A;height:13mm;margin-bottom:1.5mm}
.draft{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font-size:92pt;font-weight:700;color:#0B2239;opacity:.09;transform:rotate(-45deg)}
`

const word = (s: 'red' | 'yellow' | 'green') => html`<span class="word ${s}">${severityWord(s)}</span>`
/** Millimetres that fit a box without cropping: a defect at the edge must stay visible. */
function fit(p: { width: number; height: number }, maxW: number, maxH: number) {
  const k = Math.min(maxW / p.width, maxH / p.height)
  return { w: (p.width * k).toFixed(1), h: (p.height * k).toFixed(1) }
}

function figure(photos: PhotoMap, p: { id: string; caption: string | null }, maxW: number, maxH: number, alt: string) {
  const img = photos.get(p.id)
  if (!img) throw new Error(`photo ${p.id} was not loaded`)
  const { w, h } = fit(img, maxW, maxH)
  return html`<figure style="width:${maxW}mm"><img alt="${p.caption ?? alt}" style="width:${w}mm;height:${h}mm" src="data:image/jpeg;base64,${img.jpeg.toString('base64')}">${p.caption && html`<figcaption>${p.caption}</figcaption>`}</figure>`
}
function finding(f: ReportFinding, photos: PhotoMap) {
  const [first, ...rest] = f.photos
  return html`<div class="finding"><div class="head">
    ${first && html`<div class="pic">${figure(photos, first, 56, 62, f.title)}</div>`}
    <div class="txt"><h3>${f.number}. ${f.title}</h3><div class="where">${f.room}</div>
      <p class="pre">${f.observed}</p>
      ${f.measurement && html`<p><strong>Измерено:</strong> ${f.measurement}</p>`}
      ${f.norm && html`<p><strong>Норма:</strong> ${f.norm}</p>`}
      <p class="pre"><strong>Препоръка:</strong> ${f.recommendation || NO_RECOMMENDATION}</p>
      ${f.specialist && html`<p><strong>Специалист:</strong> ${f.specialist}</p>`}
    </div><div class="band ${f.severity}">${severityWord(f.severity)}</div></div>
    ${rest.length > 0 && html`<div class="more">${rest.map((p) => figure(photos, { ...p, caption: `Към ${f.number}. ${p.caption ?? f.title}` }, 55, 60, f.title))}</div>`}</div>`
}
const kv = (rows: [string, string][], cls = '') => html`<table class="kv ${cls}">${rows.map(([k, v]) => html`<tr><th scope="row">${k}</th><td class="pre">${v}</td></tr>`)}</table>`
/** One endless word would push the other columns off the page and shrink the whole document. */
const breakable = (c: Part): Part => (typeof c === 'string' ? new Safe(c.split(/(?<=\S{25})(?=\S)/u).map(escapeHtml).join('<wbr>')) : c)
const grid = (head: string[], rows: Part[][], cls = 'w') =>
  html`<table class="small ${cls}"><thead><tr>${head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${breakable(c)}</td>`)}</tr>`)}</tbody></table>`

/** The whole A4 report as one self-contained document: fonts, logo and photos are data URIs. */
export function reportHtml(s: ReportSnapshot, photos: PhotoMap, draft = false): string {
  const b = brand()
  const planImg = s.plan && photos.get(s.plan.photo.id)
  const planSize = planImg && fit(planImg, 173, 150)
  const steps = firstSteps(s)
  const unchecked = notCheckedGroups(s)
  const body = html`${draft && html`<div class="draft">ЧЕРНОВА</div>`}
<img class="logo" alt="House Check" src="${b.logo}">
<h1>${reportTitle}</h1><p class="sub">${reportSubtitle(s)}</p><div class="ruler"></div>
${kv(facts(s))}
<h2>Накратко</h2>
<div class="tiles">${(['red', 'yellow', 'green'] as const).map((k) => html`<div class="tile ${k}"><b>${s.counts[k]}</b>${severityWord(k)}</div>`)}</div>
${!s.findings.length && html`<p>${NO_FINDINGS}</p>`}
${s.summary && html`<p class="pre">${s.summary}</p>`}
${steps.length > 0 && html`<h2>Какво да направите първо</h2><table class="kv steps">${steps.map((g) => html`<tr><th scope="row">${g.due}</th><td>${g.findings.map((f) => html`<p><strong>${f.number}. ${f.title}</strong> (${f.room}). ${f.recommendation}</p>`)}</td></tr>`)}</table>`}
${s.findings.length > 0 && html`<h2>Къде са констатациите</h2>
${s.plan && planImg && planSize ? html`<div class="plan" style="width:${planSize.w}mm;height:${planSize.h}mm"><img alt="Чертеж на жилището" src="data:image/jpeg;base64,${planImg.jpeg.toString('base64')}">${s.plan.points.map((p) => {
    const f = s.findings.find((x) => x.number === p.findingNumber)!
    return html`<span class="dot ${f.severity}" style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%">${p.findingNumber}</span>`
  })}</div>` : ''}
${grid(['Помещение', 'Констатация', 'Ниво'], byRoom(s.findings).flatMap((g) => g.rows.map((f, i): Part[] => [i === 0 ? g.room : '', `${f.number}. ${f.title}`, word(f.severity)])))}`}
${s.findings.length > 0 && html`<h2>Констатации и препоръки</h2>${s.findings.map((f) => finding(f, photos))}`}
${s.notes.length > 0 && html`<h2>За сведение</h2><p>${NOTES_INTRO}</p>${grid(['Помещение', 'Отбелязано'], noteRows(s))}`}
${s.rooms.length > 0 && html`<h2>По помещения</h2>${
    isShort(s)
      ? grid(['Помещение', 'Размери', 'Площ', 'Стени', 'Таван', 'Под'], s.rooms.filter((r) => r.dimensions || r.surfaces.length).map((r) => [r.name, r.dimensions ?? '–', r.area ?? '–', surface(r, 'Стени'), surface(r, 'Таван'), surface(r, 'Под')]))
      : s.rooms.map((r) => html`<div class="${roomRows(r).length <= 30 && (r.conclusion?.length ?? 0) < 800 ? 'room' : ''}"><h3>${r.name}</h3><div class="dl">${roomRows(r).map(([k, v]) => html`<div class="${v.length > 24 ? 'wide' : ''}"><b>${k}</b><span>${v}</span></div>`)}</div>${r.conclusion && html`<p class="pre" style="margin-top:2mm"><strong>Извод:</strong> ${r.conclusion}</p>`}</div>`)
  }`}
${s.measurements.length > 0 && html`<h2>Измервания с уред</h2>${grid(['Помещение', 'Уред', 'Място', 'Показание', 'Показва проблем', 'Снимка'], s.measurements.map((m) => [m.room, m.device || '–', m.place || '–', m.value || '–', problemWord(m.problem), m.photo ? figure(photos, { ...m.photo, caption: null }, 32, 32, m.place) : '–']))}`}
${s.inventory.length > 0 && html`<h2>Опис на мебели и уреди</h2>${grid(INVENTORY_HEAD, s.inventory.map(inventoryRow), 'inv')}`}
${s.ok.length > 0 && html`<h2>Какво е наред</h2>${grid(['Помещение', 'Проверено и отбелязано като добро'], s.ok.map((o) => [o.room, o.items.join('; ')]))}`}
${(unchecked.length > 0 || s.outOfScope.length > 0) && html`<h2>Какво не е проверено и защо</h2>
${unchecked.length > 0 && grid(['Помещение', 'Непроверено', 'Причина'], unchecked.flatMap((g) => g.reasons.map((r, i): Part[] => [i === 0 ? g.room : '', r.items.join('; '), r.reason])))}
${s.outOfScope.length > 0 && html`<ul style="margin-top:3mm">${s.outOfScope.map((t) => html`<li>${t}</li>`)}</ul>`}`}
<div class="keep"><h2>Какво означават нивата</h2><table>${(['red', 'yellow', 'green'] as const).map((k) => html`<tr><td style="width:26mm">${word(k)}</td><td>${SEVERITY_MEANING[k]}${k === 'green' && ` ${GREEN_MEANING}`}</td></tr>`)}</table></div>
<div class="keep"><h2>Обхват на доклада</h2>${s.texts.scope && html`<p class="pre">${s.texts.scope}</p>`}<p><strong>${s.texts.disclaimer}</strong></p></div>
<div class="keep"><h2>Подпис</h2><div class="sign"><div><div class="line"></div><strong>${orToFill(s.engineerName)}</strong><br>Извършил огледа, инженер</div><div><div class="line"></div><strong>${orToFill(s.reviewerName)}</strong><br>Одобрил доклада</div></div>
<h3>Данни на фирмата</h3>${kv(companyRows(s), 'small')}</div>`

  const footer = `font-family:Manrope;font-size:8pt;color:#3B4A5A;vertical-align:top;padding-top:4mm;white-space:nowrap`
  return `<!DOCTYPE html><html lang="bg"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"><title>${escapeHtml(`${reportTitle} ${reportLabel(s)}`)}</title><style>${b.fonts}${CSS}
@page{size:A4;margin:15mm 18mm 20mm;@bottom-left{content:${cssString(`Доклад ${reportLabel(s)}${draft ? `. ${DRAFT_NOTE}` : ''}`)};${footer}}@bottom-center{content:"housecheck.bg";${footer}}@bottom-right{content:"страница " counter(page) " от " counter(pages);${footer}}}</style></head><body>${body.s}</body></html>`
}
