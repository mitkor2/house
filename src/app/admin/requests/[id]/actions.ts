'use server'
import { z } from 'zod'
import { sofiaToUtc } from '@/domain/time'
import { requireUser } from '@/server/auth/session'
import { action } from '@/server/errors'
import { cancelRequest, closeRequest, recordCall, resumeCalling, returnToCalling } from '@/server/requests/calls'
import { applyPrice, setManualPrice, updateDetails, updateInternal, type DetailsInput, type InternalInput } from '@/server/requests/update'

const id = z.uuid()
const note = z.string().trim().max(1000, 'Най-много 1000 знака.')
const callSchema = z.object({
  requestId: id,
  attemptId: id,
  outcome: z.enum(['talked', 'no_answer', 'call_later', 'declined']),
  note: note.optional(),
  /** Sofia wall-clock time */
  callback: z.object({ date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).optional(),
})
export async function recordCallAction(input: z.input<typeof callSchema>) {
  return action(async () => {
    const actor = await requireUser('admin')
    const { callback, ...a } = callSchema.parse(input)
    return recordCall({ ...a, callbackAt: callback && sofiaToUtc(callback.date, callback.time), actor })
  })
}
const reasonSchema = z.object({ requestId: id, reason: note.min(1, 'Напишете причина.') })
export async function cancelRequestAction(input: z.input<typeof reasonSchema>) {
  return action(async () => {
    const actor = await requireUser('admin')
    await cancelRequest({ ...reasonSchema.parse(input), actor })
  })
}
export async function returnToCallingAction(input: z.input<typeof reasonSchema>) {
  return action(async () => {
    const actor = await requireUser('admin')
    await returnToCalling({ ...reasonSchema.parse(input), actor })
  })
}
export async function resumeCallingAction(requestId: string) {
  return action(async () => {
    const actor = await requireUser('admin')
    await resumeCalling({ requestId: id.parse(requestId), actor })
  })
}
export async function saveDetailsAction(requestId: string, input: DetailsInput) {
  return action(async () => {
    const actor = await requireUser('admin')
    await updateDetails({ requestId: id.parse(requestId), input, actor })
  })
}
export async function saveInternalAction(requestId: string, input: InternalInput) {
  return action(async () => {
    const actor = await requireUser('admin')
    await updateInternal({ requestId: id.parse(requestId), input, actor })
  })
}
export async function applyPriceAction(requestId: string, expectedGrossCents: number | null) {
  return action(async () => {
    const actor = await requireUser('admin')
    await applyPrice({ requestId: id.parse(requestId), expectedGrossCents: z.number().int().nullable().parse(expectedGrossCents), actor })
  })
}
export async function setManualPriceAction(requestId: string, price: string, expectedGrossCents: number | null) {
  return action(async () => {
    const actor = await requireUser('admin')
    await setManualPrice({ requestId: id.parse(requestId), price: z.string().parse(price), expectedGrossCents: z.number().int().nullable().parse(expectedGrossCents), actor })
  })
}
export async function closeRequestAction(requestId: string) {
  return action(async () => {
    const actor = await requireUser('admin')
    await closeRequest({ requestId: id.parse(requestId), actor })
  })
}
