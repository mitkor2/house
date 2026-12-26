'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireUser } from '@/server/auth/session'
import { action, notFound } from '@/server/errors'
import { extendLink, retryPdf, revokeLink, sendReport } from '@/server/report/admin'
import { resendReport } from '@/server/report/deliver'

const id = (x: unknown) => { const r = z.uuid().safeParse(x); if (!r.success) throw notFound(); return r.data }
/** Every action here is admin only. */
const run = (fn: (user: Awaited<ReturnType<typeof requireUser>>) => Promise<void>) =>
  action(async () => {
    await fn(await requireUser('admin'))
    revalidatePath('/admin/reports', 'layout')
  })
export async function sendAction(inspectionId: string, email: string | null) {
  return run((u) => sendReport(u, id(inspectionId), z.email('Въведете валиден имейл.').max(200).nullable().parse(email?.trim().toLowerCase() || null)))
}
export async function resendAction(reportId: string) { return run((u) => resendReport(id(reportId), u.id)) }
export async function retryPdfAction(inspectionId: string) { return run(() => retryPdf(id(inspectionId))) }
export async function revokeLinkAction(linkId: string) { return run((u) => revokeLink(u.id, id(linkId))) }
export async function extendLinkAction(linkId: string) { return run((u) => extendLink(u.id, id(linkId))) }
