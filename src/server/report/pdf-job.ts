import 'server-only'

/** OWNER: report agent. Job 'report.pdf': render once, store, then notify 'report.ready' and approved -> sent when the client has an e-mail. */
export async function renderReportPdf(_reportVersionId: string): Promise<void> { throw new Error('not implemented') }
