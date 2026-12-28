import 'server-only'

const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
export type ReportFormat = keyof typeof TYPES
export const isFormat = (x: string): x is ReportFormat => Object.hasOwn(TYPES, x)

/** A report made on the spot, sent as a download that nobody may keep in a cache. */
export const fileResponse = (file: Buffer, format: ReportFormat, name: string) =>
  new Response(new Uint8Array(file), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store' } })
