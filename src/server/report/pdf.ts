import 'server-only'
import { chromium } from 'playwright'
import type { ReportSnapshot } from '@/domain/report/types'
import { reportHtml } from './html'
import { loadPhotos, type PhotoMap } from './photos'

/** Prints our own HTML with scripts off and every request refused; only data URIs load. */
export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true, locale: 'bg-BG' })
    await context.route('**/*', (r) => r.abort())
    const page = await context.newPage()
    await page.setContent(html, { waitUntil: 'load', timeout: 60_000 })
    return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
  } finally {
    await browser.close()
  }
}
export async function renderPdf(s: ReportSnapshot, photos?: PhotoMap, draft = false): Promise<Buffer> {
  return htmlToPdf(reportHtml(s, photos ?? (await loadPhotos(s)), draft))
}
