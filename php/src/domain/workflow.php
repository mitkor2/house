<?php
namespace HC\domain\workflow;

const STATUSES = ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled'];
/** What a reviewer may open: handed in at least once. */
const REVIEWABLE = ['submitted', 'in_review', 'returned', 'approved', 'sent', 'closed'];
/** While the engineer may still change findings. */
const ENGINEER_EDITS = ['in_progress', 'returned'];
const CANCELLABLE = ['new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned'];

/** The only place that defines how a request moves. from => to => [who, note required, needs appointment] */
const TRANSITIONS = [
  'new' => ['calling' => ['admin']],
  'calling' => ['no_answer' => ['admin'], 'scheduled' => ['admin', false, true]],
  'no_answer' => ['calling' => ['admin']],
  'scheduled' => ['in_progress' => ['assigned_engineer', false, true], 'calling' => ['admin', true]],
  'in_progress' => ['submitted' => ['assigned_engineer']],
  'submitted' => ['in_review' => ['admin']],
  'in_review' => ['returned' => ['admin', true], 'approved' => ['admin']],
  'returned' => ['submitted' => ['assigned_engineer']],
  'approved' => ['sent' => ['admin_or_system'], 'in_review' => ['admin', true]],
  // Corrections after sending reopen the review and end in a new report version.
  'sent' => ['closed' => ['admin_or_system'], 'in_review' => ['admin', true]],
  'closed' => ['in_review' => ['admin', true]],
];
const TRANSITION_ERROR_LABEL = [
  'not_allowed' => 'Това действие не е възможно в сегашното състояние на заявката.',
  'forbidden' => 'Нямате права за това действие.',
  'note_required' => 'Напишете причина.',
  'appointment_required' => 'Първо потвърдете час и инженер.',
];
/** Two kinds of people: everybody inspects, only an admin reviews, returns and approves, also an inspection of their own (DECISIONS.md D52). */
function fullRoles(array $chosen): array { return in_array('admin', $chosen, true) ? ['admin', 'engineer'] : ['engineer']; }
/** @param array $f {actor: ?{id, roles}, engineerId, note?, hasActiveAppointment, hasApprovedVersion?}; a null actor is the system */
function checkTransition(string $from, string $to, array $f): ?string {
  $edge = TRANSITIONS[$from][$to] ?? ($to === 'cancelled' && in_array($from, CANCELLABLE, true) ? ['admin', true] : null);
  if (!$edge) return 'not_allowed';
  if ($to === 'cancelled' && !empty($f['hasApprovedVersion'])) return 'not_allowed';
  $actor = $f['actor'] ?? null;
  $roles = $actor['roles'] ?? [];
  $isAdmin = in_array('admin', $roles, true);
  $engineer = $f['engineerId'] ?? null;
  $error = match ($edge[0]) {
    'admin' => $isAdmin ? null : 'forbidden',
    'admin_or_system' => $actor && !$isAdmin ? 'forbidden' : null,
    'assigned_engineer' => $actor && in_array('engineer', $roles, true) && $actor['id'] === $engineer ? null : 'forbidden',
  };
  if ($error) return $error;
  if (!empty($edge[1]) && \HC\js_trim($f['note'] ?? '') === '') return 'note_required';
  if (!empty($edge[2]) && !$f['hasActiveAppointment']) return 'appointment_required';
  return null;
}
