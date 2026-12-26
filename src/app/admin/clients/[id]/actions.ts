'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireUser } from '@/server/auth/session'
import { action, AppError, type ActionResult } from '@/server/errors'
import { eraseClient } from '@/server/maintenance'
import { ERASE_WORD } from './word'

export async function erase(clientId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return action(async () => {
    const actor = await requireUser('admin')
    if (String(form.get('confirm') ?? '').trim() !== ERASE_WORD) throw new AppError(422, `Напишете ${ERASE_WORD}, за да потвърдите.`, 'confirm')
    await eraseClient(z.uuid().parse(clientId), actor)
    revalidatePath('/admin', 'layout')
    return undefined
  })
}
