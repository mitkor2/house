'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireUser } from '@/server/auth/session'
import { action, type ActionResult } from '@/server/errors'
import { openInspection } from '@/server/inspections/visits'

export async function openVisit(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  return action(async () => {
    const user = await requireUser('engineer')
    const id = await openInspection(user.id, z.uuid().parse(form.get('requestId')))
    redirect(`/engineer/inspections/${id}`)
  })
}
