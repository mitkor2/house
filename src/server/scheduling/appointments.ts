import 'server-only'
import type { SessionUser } from '../auth/session'

/** OWNER: scheduling agent. */
export type BusySlot = { appointmentId: string; engineerId: string; startsAt: Date; endsAt: Date; blockedUntil: Date; requestNumber: string; district: string | null }

/** Books or moves the visit: conflict -> AppError 409 "slot_taken". Books: calling -> scheduled. Moves: keeps the old row as 'moved', bumps sequence. Notifies. */
export async function confirmAppointment(_a: { requestId: string; engineerId: string; startsAt: Date; actor: SessionUser; note?: string }): Promise<{ appointmentId: string }> { throw new Error('not implemented') }
/** Use when a scheduled request is cancelled or goes back to calling. Same transaction as transition(). Returns message ids. */
export async function cancelActiveAppointment(_tx: import('../db').Tx, _requestId: string): Promise<string[]> { throw new Error('not implemented') }
export async function busySlots(_from: Date, _to: Date): Promise<BusySlot[]> { throw new Error('not implemented') }
