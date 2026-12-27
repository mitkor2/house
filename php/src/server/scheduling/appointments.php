<?php
namespace HC\server\scheduling\appointments;
use HC\AppError;
use function HC\{db, forbidden, iso, js_trim, not_found, now, violates};
use function HC\domain\schedule\{isWithinWorkingHours, visitEnd};
use function HC\domain\time\formatDateTime;
use function HC\server\audit\audit;
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\settings\getSetting;
use function HC\server\workflow\transition\transition;

function slotTaken(): AppError { return new AppError(409, 'Инженерът вече има оглед по това време (с включено време за път). Изберете друг час.', 'slot_taken'); }

/** Slot length for a request; an undecided package is planned like the main one. */
function visitDuration(?int $packageMin): int { return $packageMin ?? db()->one('packages', "level = 'detailed'", [], ['durationMin'])['durationMin']; }

/**
 * Books or moves the visit: conflict -> AppError 409 "slot_taken". Books: calling -> scheduled (new/no_answer pass
 * through calling first). Moves: keeps the old row as 'moved', bumps sequence. Notifies.
 * Outside working hours -> 409 "outside_hours" unless allowOutsideHours.
 * @param array $a {requestId, engineerId, startsAt, actor, note?, allowOutsideHours?}
 */
function confirmAppointment(array $a): array {
  if (!in_array('admin', $a['actor']['roles'], true)) throw forbidden();
  if (!($a['startsAt'] ?? null) instanceof \DateTimeImmutable) throw new AppError(422, 'Изберете ден и час.', 'invalid');
  if ($a['startsAt'] <= now()) throw new AppError(422, 'Този час вече е минал.', 'in_past');
  try {
    [$appointmentId, $messages] = db()->tx(fn() => book($a));
  } catch (\PDOException $e) {
    if (violates($e, 'appointments_no_overlap')) throw slotTaken();
    if (violates($e, 'appointments_one_active_per_request')) throw new AppError(409, 'Часът на тази заявка току-що беше променен. Опреснете страницата.', 'conflict');
    throw $e;
  }
  flushMessages($messages);
  return ['appointmentId' => $appointmentId];
}

function book(array $a): array {
  [$startsAt, $actor, $requestId] = [$a['startsAt'], $a['actor'], $a['requestId']];
  $request = db()->lock('requests', $requestId, ['status', 'engineerFeeCents', 'packageId', 'propertyId']) ?? throw not_found();
  // Bookings of one engineer are serialised, so two of them cannot both find the hour free.
  db()->raw('SELECT 1 FROM users WHERE id = ? FOR UPDATE', [$a['engineerId']]);
  $engineer = db()->one('users', "id = ? AND active = 1 AND EXISTS (SELECT 1 FROM roles r WHERE r.user_id = users.id AND r.role = 'engineer')", [$a['engineerId']], ['id', 'feeCents'])
    ?? throw new AppError(422, 'Изберете активен инженер.', 'bad_engineer');
  $inspection = db()->one('inspections', 'request_id = ?', [$requestId], ['id', 'startedAt', 'engineerId', 'reviewerId']);
  $appointments = db()->select('appointments', 'request_id = ?', [$requestId], ['id', 'status', 'sequence', 'engineerId', 'startsAt', 'endsAt', 'reminderSentAt'], 'ORDER BY sequence DESC');
  $current = array_values(array_filter($appointments, fn($x) => $x['status'] === 'active'))[0] ?? null;
  $moving = $request['status'] === 'scheduled';
  if ($inspection && $inspection['startedAt']) throw new AppError(409, 'Огледът вече е започнал и часът не може да се мести.', 'already_started');
  if (!$moving && !in_array($request['status'], ['new', 'calling', 'no_answer'], true)) throw new AppError(409, 'В това състояние на заявката час не може да се потвърди или премести.', 'not_allowed');
  $p = db()->get('properties', $request['propertyId'], ['type', 'city']);
  if (!$p['type'] || $p['city'] === '') throw new AppError(422, 'Попълнете населеното място и вида на имота. После запазете час.', 'no_property');

  $hours = getSetting('workingHours');
  $duration = visitDuration(db()->get('packages', $request['packageId'], ['durationMin'])['durationMin'] ?? null);
  $endsAt = visitEnd($startsAt, $duration);
  $blockedUntil = visitEnd($endsAt, getSetting('travelMinutes'));
  // The same hour is booked again only to give it the length of a package chosen later.
  $sameHour = $current && $current['engineerId'] === $engineer['id'] && $current['startsAt'] == $startsAt;
  if ($sameHour && $current['endsAt'] == $endsAt) throw new AppError(409, 'Това е сегашният час на огледа.', 'same_slot');
  if (!($a['allowOutsideHours'] ?? false) && !isWithinWorkingHours($startsAt, $endsAt, $hours)) throw new AppError(409, "Огледът излиза извън работното време ({$hours['from']} до {$hours['to']}).", 'outside_hours');
  if (db()->count('appointments', "engineer_id = ? AND status = 'active' AND request_id <> ? AND starts_at < ? AND blocked_until > ?", [$engineer['id'], $requestId, $blockedUntil, $startsAt])) throw slotTaken();

  if ($current) db()->update('appointments', ['status' => 'moved'], 'id = ?', [$current['id']]);
  $id = db()->insert('appointments', [
    'requestId' => $requestId, 'engineerId' => $engineer['id'], 'startsAt' => $startsAt, 'endsAt' => $endsAt, 'blockedUntil' => $blockedUntil, 'status' => 'active',
    'sequence' => $appointments ? $appointments[0]['sequence'] + 1 : 0, 'createdById' => $actor['id'], 'reminderSentAt' => $sameHour ? $current['reminderSentAt'] : null,
  ])['id'];
  $note = js_trim($a['note'] ?? '') ?: null;
  // Fee snapshot follows the engineer; an amount an admin already agreed stays while the engineer is the same.
  $previous = $appointments[0]['engineerId'] ?? null;
  if ($request['engineerFeeCents'] === null || ($previous && $previous !== $engineer['id'])) db()->update('requests', ['engineerFeeCents' => $engineer['feeCents']], 'id = ?', [$requestId]);
  if ($inspection && $inspection['engineerId'] !== $engineer['id'])
    db()->update('inspections', ['engineerId' => $engineer['id']] + ($inspection['reviewerId'] === $engineer['id'] ? ['reviewerId' => null] : []), 'id = ?', [$inspection['id']]);

  if ($moving) {
    $what = $current ? ($sameHour ? "Нова продължителност: $duration мин." : 'Преместен от ' . formatDateTime($current['startsAt']) . '.') : null;
    db()->insert('request_events', ['requestId' => $requestId, 'actorId' => $actor['id'], 'fromStatus' => 'scheduled', 'toStatus' => 'scheduled', 'note' => implode(' ', array_filter([$what, $note], fn($x) => $x !== null)) ?: null]);
  } else {
    if ($request['status'] !== 'calling') transition($requestId, 'calling', $actor);
    // The booking settles any pending callback, so the request leaves the call lists.
    transition($requestId, 'scheduled', $actor, $note, ['callAt' => null, 'needsDecision' => false]);
  }
  audit($actor['id'], $current ? 'appointment.moved' : 'appointment.confirmed', 'appointment', $id, ['requestId' => $requestId, 'engineerId' => $engineer['id']] + ($current ? ['previousId' => $current['id']] : []));
  return [$id, notify($current && !$sameHour
    ? ['type' => 'appointment.moved', 'appointmentId' => $id, 'previousStartsAt' => iso($current['startsAt'])]
    : ['type' => 'appointment.confirmed', 'appointmentId' => $id])];
}

/** Use when a scheduled request is cancelled or goes back to calling. Same transaction as transition(). Returns message ids. */
function cancelActiveAppointment(string $requestId): array {
  $active = db()->one('appointments', "request_id = ? AND status = 'active'", [$requestId], ['id', 'startsAt']);
  if (!$active) return [];
  // The bumped SEQUENCE makes calendars accept the cancellation.
  $n = db()->exec("UPDATE appointments SET status = 'cancelled', sequence = sequence + 1 WHERE id = ? AND status = 'active'", [$active['id']]);
  // Nobody needs to hear that a visit from the past will not take place.
  return $n && $active['startsAt'] > now() ? notify(['type' => 'appointment.cancelled', 'appointmentId' => $active['id']]) : [];
}

function busySlots(\DateTimeInterface $from, \DateTimeInterface $to): array {
  return array_map(function ($r) {
    $a = \HC\DB::typed('appointments', $r);
    return ['appointmentId' => $a['id'], 'engineerId' => $a['engineerId'], 'startsAt' => $a['startsAt'], 'endsAt' => $a['endsAt'], 'blockedUntil' => $a['blockedUntil'], 'requestNumber' => $r['number'], 'district' => $r['district']];
  }, db()->raw("SELECT a.id, a.engineer_id, a.starts_at, a.ends_at, a.blocked_until, q.number, p.district FROM appointments a JOIN requests q ON q.id = a.request_id JOIN properties p ON p.id = q.property_id
    WHERE a.status = 'active' AND a.starts_at < ? AND a.blocked_until > ? ORDER BY a.starts_at", [$to, $from]));
}
