'use server'
import { action, type ActionResult } from '@/server/errors'
import { enforceIp } from '@/server/rate-limit'
import { submitRequest, type Submitted } from '@/server/requests/submit'

export async function submit(input: unknown): Promise<ActionResult<Submitted>> {
  return action(async () => {
    await enforceIp('request-ip', 10, 3600)
    return submitRequest(input)
  })
}
