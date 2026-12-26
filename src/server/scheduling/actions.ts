'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { visitStart } from '@/domain/schedule'
import { requireUser } from '../auth/session'
import { action, AppError } from '../errors'
import { confirmAppointment } from './appointments'

const input = z.object({
  requestId: z.uuid(), engineerId: z.uuid(), date: z.iso.date(), time: z.string().regex(/^\d{2}:\d{2}$/),
  note: z.string().trim().max(500).optional(), allowOutsideHours: z.boolean().default(false),
})
export async function confirmVisit(raw: z.input<typeof input>) {
  return action(async () => {
    const actor = await requireUser('admin')
    const { date, time, ...a } = input.parse(raw)
    const startsAt = visitStart(date, time)
    if (!startsAt) throw new AppError(422, 'Няма такъв час на този ден.', 'invalid')
    const r = await confirmAppointment({ ...a, startsAt, actor })
    revalidatePath('/admin', 'layout')
    return r
  })
}
