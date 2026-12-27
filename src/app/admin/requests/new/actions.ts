'use server'
import type { CallRequest } from '@/domain/request-form'
import { requireUser } from '@/server/auth/session'
import { action } from '@/server/errors'
import { addCallRequest } from '@/server/requests/submit'

export async function addCallRequestAction(input: CallRequest) {
  return action(async () => {
    const actor = await requireUser('admin')
    return addCallRequest({ input, actor })
  })
}
