'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { action, notFound } from '@/server/errors'
import { enforceIp } from '@/server/rate-limit'
import { createShare, revokeShare } from '@/server/report/share'

const token = z.string().max(100)
export async function createShareAction(input: { token: string; label: string }) {
  return action(async () => {
    await enforceIp('report-share', 20, 3600)
    const a = z.object({ token, label: z.string().trim().max(60, 'До 60 знака.') }).parse(input)
    const { url } = await createShare(a.token, a.label)
    revalidatePath('/r/[token]', 'page')
    return { url }
  })
}
export async function revokeShareAction(input: { token: string; linkId: string }) {
  return action(async () => {
    const a = z.object({ token, linkId: z.uuid() }).safeParse(input)
    if (!a.success) throw notFound()
    await revokeShare(a.data.token, a.data.linkId)
    revalidatePath('/r/[token]', 'page')
  })
}
