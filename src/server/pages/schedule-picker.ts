import 'server-only'
import { sofiaDay, sofiaToday } from '@/domain/time'
import { db } from '../db'
import { busySlots, visitDuration } from '../scheduling/appointments'
import { getSetting } from '../settings'

/** How far ahead a visit can be booked from the picker. */
const HORIZON_DAYS = 120

/** What components/schedule-picker.tsx shows; null for an unknown request. Admin only. */
export async function pickerData(requestId: string) {
  const request = await db.request.findUnique({
    where: { id: requestId },
    select: {
      status: true, preferredSlots: true, asap: true, signingDeadline: true,
      client: { select: { email: true } },
      package: { select: { name: true, durationMin: true } },
      inspection: { select: { startedAt: true } },
      appointments: { orderBy: { sequence: 'desc' }, select: { id: true, status: true, startsAt: true, endsAt: true, engineer: { select: { id: true, name: true } } } },
    },
  })
  if (!request) return null
  const from = sofiaDay(sofiaToday()).start
  const to = new Date(from.getTime() + HORIZON_DAYS * 86_400_000)
  const [engineers, busy, workingHours, travelMin, durationMin] = await Promise.all([
    db.user.findMany({ where: { active: true, roles: { some: { role: 'engineer' } } }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    busySlots(from, to), getSetting('workingHours'), getSetting('travelMinutes'), visitDuration(request.package?.durationMin),
  ])
  return { request, engineers, busy, workingHours, travelMin, durationMin, from, to }
}
