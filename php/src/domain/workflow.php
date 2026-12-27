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
  'submitted' => ['in_review' => ['other_reviewer']],
  'in_review' => ['returned' => ['other_reviewer', true], 'approved' => ['other_reviewer']],
  'returned' => ['submitted' => ['assigned_engineer']],
  'approved' => ['sent' => ['admin_or_system'], 'in_review' => ['other_reviewer', true]],
  // Corrections after sending reopen the review and end in a new report version.
  'sent' => ['closed' => ['admin_or_system'], 'in_review' => ['other_reviewer', true]],
  'closed' => ['in_review' => ['other_reviewer', true]],
];
const TRANSITION_ERROR_LABEL = [
  'not_allowed' => 'Това действие не е възможно в сегашното състояние на заявката.',
  'forbidden' => 'Нямате права за това действие.',
  'own_inspection' => 'Не може да проверявате или одобрявате собствен оглед.',
  'note_required' => 'Напишете причина.',
  'appointment_required' => 'Първо потвърдете час и инженер.',
];
/** Everybody inspects and reviews, an admin also runs the office. Nobody reviews their own inspection. */
function fullRoles(array $chosen): array { return in_array('admin', $chosen, true) ? ['admin', 'engineer', 'reviewer'] : ['engineer', 'reviewer']; }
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
    'other_reviewer' => !$actor || !(in_array('reviewer', $roles, true) || $isAdmin) ? 'forbidden' : (!$engineer || $actor['id'] === $engineer ? 'own_inspection' : null),
  };
  if ($error) return $error;
  if (!empty($edge[1]) && \HC\js_trim($f['note'] ?? '') === '') return 'note_required';
  if (!empty($edge[2]) && !$f['hasActiveAppointment']) return 'appointment_required';
  return null;
}
