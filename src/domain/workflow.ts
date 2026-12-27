export type Status =
  | 'new' | 'calling' | 'no_answer' | 'scheduled' | 'in_progress' | 'submitted'
  | 'in_review' | 'returned' | 'approved' | 'sent' | 'closed' | 'cancelled'
export type Role = 'admin' | 'engineer' | 'reviewer'
/** The company has two kinds of people: everybody inspects and reviews, an admin also runs the office. Nobody reviews their own inspection. */
export const fullRoles = (chosen: readonly Role[]): Role[] => (chosen.includes('admin') ? ['admin', 'engineer', 'reviewer'] : ['engineer', 'reviewer'])

/** What a reviewer may open: handed in at least once. Before that the inspection is between the engineer and the admins. */
export const REVIEWABLE: Status[] = ['submitted', 'in_review', 'returned', 'approved', 'sent', 'closed']

/** While the engineer may still change findings. */
export const ENGINEER_EDITS: Status[] = ['in_progress', 'returned']

export type TransitionFacts = {
  /** Null = the system (jobs, public form). */
  actor: { id: string; roles: readonly Role[] } | null
  engineerId: string | null
  note?: string | null
  hasActiveAppointment: boolean
  /** A version was approved before: the client may already hold the report, so a correction cannot be cancelled. */
  hasApprovedVersion?: boolean
}
export type TransitionError =
  | 'not_allowed' | 'forbidden' | 'own_inspection' | 'note_required' | 'appointment_required'

type Edge = {
  who: 'admin' | 'assigned_engineer' | 'other_reviewer' | 'admin_or_system'
  noteRequired?: boolean
  needsAppointment?: boolean
}
const A: Edge = { who: 'admin' }

/** The only place that defines how a request moves. */
export const TRANSITIONS: Partial<Record<Status, Partial<Record<Status, Edge>>>> = {
  new: { calling: A },
  calling: { no_answer: A, scheduled: { ...A, needsAppointment: true } },
  no_answer: { calling: A },
  scheduled: { in_progress: { who: 'assigned_engineer', needsAppointment: true }, calling: { ...A, noteRequired: true } },
  in_progress: { submitted: { who: 'assigned_engineer' } },
  submitted: { in_review: { who: 'other_reviewer' } },
  in_review: { returned: { who: 'other_reviewer', noteRequired: true }, approved: { who: 'other_reviewer' } },
  returned: { submitted: { who: 'assigned_engineer' } },
  approved: { sent: { who: 'admin_or_system' }, in_review: { who: 'other_reviewer', noteRequired: true } },
  // Corrections after sending reopen the review and end in a new report version.
  sent: { closed: { who: 'admin_or_system' }, in_review: { who: 'other_reviewer', noteRequired: true } },
  closed: { in_review: { who: 'other_reviewer', noteRequired: true } },
}
const CANCELLABLE: Status[] = ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned']
for (const s of CANCELLABLE) TRANSITIONS[s] = { ...TRANSITIONS[s], cancelled: { who: 'admin', noteRequired: true } }

export function checkTransition(from: Status, to: Status, f: TransitionFacts): TransitionError | null {
  const edge = TRANSITIONS[from]?.[to]
  if (!edge) return 'not_allowed'
  if (to === 'cancelled' && f.hasApprovedVersion) return 'not_allowed'
  const roles = f.actor?.roles ?? []
  const isAdmin = roles.includes('admin')
  switch (edge.who) {
    case 'admin':
      if (!isAdmin) return 'forbidden'
      break
    case 'admin_or_system':
      if (f.actor && !isAdmin) return 'forbidden'
      break
    case 'assigned_engineer':
      if (!f.actor || !roles.includes('engineer') || f.actor.id !== f.engineerId) return 'forbidden'
      break
    case 'other_reviewer':
      if (!f.actor || !(roles.includes('reviewer') || isAdmin)) return 'forbidden'
      if (!f.engineerId || f.actor.id === f.engineerId) return 'own_inspection'
  }
  if (edge.noteRequired && !f.note?.trim()) return 'note_required'
  if (edge.needsAppointment && !f.hasActiveAppointment) return 'appointment_required'
  return null
}

export const TRANSITION_ERROR_LABEL: Record<TransitionError, string> = {
  not_allowed: 'Това действие не е възможно в сегашното състояние на заявката.',
  forbidden: 'Нямате права за това действие.',
  own_inspection: 'Не може да проверявате или одобрявате собствен оглед.',
  note_required: 'Напишете причина.',
  appointment_required: 'Първо потвърдете час и инженер.',
}
