<?php
namespace HC\server\maintenance;
use HC\AppError;
use function HC\{db, forbidden, iso, log_error, not_found, now};
use function HC\domain\time\zone;
use function HC\server\audit\audit;
use function HC\server\settings\getSetting;
use function HC\server\storage\storage;
use const HC\domain\labels\STATUS_LABEL;
use const HC\server\requests\access\ERASED;

const ERASED_NAME = 'Изтрити данни';
/** Nothing is running and nothing is waiting for the client. */
const FINISHED = ['sent', 'closed', 'cancelled'];

/** Same day some months earlier, or the last day of a shorter month (PHP alone would run into the next month). */
function monthsBefore(\DateTimeImmutable $now, int $months): \DateTimeImmutable {
  $d = $now->setTimezone(zone());
  $m = $d->modify('first day of this month')->modify("-$months months");
  return $m->setDate((int) $m->format('Y'), (int) $m->format('n'), min((int) $d->format('j'), (int) $m->format('t')))->setTimezone(\HC\utc());
}
/** Nightly job: expired sessions and counters, then retention by setting `retentionMonths` (null = keep everything). */
function nightly(?\DateTimeImmutable $now = null): void {
  $now ??= now();
  db()->delete('sessions', 'expires_at < ?', [$now]);
  db()->delete('rate_limits', 'window_ends_at < ?', [$now]);

  $months = getSetting('retentionMonths');
  if ($months === null) return;
  $cutoff = monthsBefore($now, $months);
  $expired = 'q.status IN (?) AND q.created_at < ? AND NOT EXISTS (SELECT 1 FROM request_events e WHERE e.request_id = q.id AND e.created_at >= ?)';
  $given = [FINISHED, $cutoff, $cutoff];
  $failed = 0;
  foreach (db()->raw("SELECT c.id FROM clients c WHERE c.anonymized_at IS NULL AND EXISTS (SELECT 1 FROM requests q WHERE q.client_id = c.id AND $expired)", $given) as ['id' => $id]) {
    try {
      db()->tx(function () use ($id, $expired, $given) {
        lockClient($id);
        $due = array_column(db()->raw("SELECT q.id FROM requests q WHERE q.client_id = ? AND q.track_token_hash NOT LIKE ? AND $expired", [$id, ERASED . '%', ...$given]), 'id');
        if ($due) eraseRequests($due);
        $kept = db()->count('requests', 'client_id = ? AND track_token_hash NOT LIKE ?', [$id, ERASED . '%']);
        if (!$kept) anonymise($id);
        if ($due || !$kept) audit(null, 'privacy.retention', 'client', $id, ['requestIds' => $due, 'clientErased' => !$kept]);
      });
    } catch (\Throwable $e) {
      $failed++;
      log_error('retention failed', $e, ['clientId' => $id]);
    }
  }
  if ($failed) throw new \RuntimeException('retention incomplete');
}

/** Erases one client on request. Refused while a request is still being worked on. */
function eraseClient(string $clientId, array $actor): void {
  if (!in_array('admin', $actor['roles'], true)) throw forbidden();
  db()->tx(function () use ($clientId, $actor) {
    if (lockClient($clientId)['anonymizedAt']) throw new AppError(409, 'Данните на този клиент вече са изтрити.', 'already_erased');
    $requests = db()->select('requests', 'client_id = ?', [$clientId], ['id', 'number', 'status']);
    $open = array_filter($requests, fn($r) => !in_array($r['status'], FINISHED, true));
    if ($open) throw new AppError(409, 'Има незавършени заявки: ' . implode(', ', array_column($open, 'number')) . '. Първо ги приключете или откажете.', 'open_requests');
    $ids = array_column($requests, 'id');
    eraseRequests($ids);
    anonymise($clientId);
    audit($actor['id'], 'privacy.erased', 'client', $clientId, ['requestIds' => $ids]);
  });
}
function lockClient(string $id): array { return db()->lock('clients', $id, ['anonymizedAt']) ?? throw not_found(); }
function anonymise(string $id): void { db()->update('clients', ['name' => ERASED_NAME, 'phone' => ERASED . $id, 'email' => null, 'anonymizedAt' => now()], 'id = ?', [$id]); }

/**
 * Keeps what the statistics need (numbers, dates, statuses, district, price) and removes the rest. Files go last but
 * before the commit: if the store fails, everything rolls back and the keys are still known for the next attempt.
 */
function eraseRequests(array $requestIds): void {
  if (!$requestIds) return;
  $inspections = array_column(db()->select('inspections', 'request_id IN (?)', [$requestIds], ['id']), 'id');
  $reports = array_column(db()->select('reports', 'inspection_id IN (?)', [$inspections], ['id']), 'id');
  $keys = [];
  foreach (db()->select('photos', 'inspection_id IN (?)', [$inspections], ['originalKey', 'reportKey', 'annotatedKey']) as $p) array_push($keys, ...array_values($p));
  array_push($keys, ...array_column(db()->select('report_versions', 'report_id IN (?)', [$reports], ['pdfKey']), 'pdfKey'));

  db()->delete('report_links', 'report_id IN (?)', [$reports]);
  // The variable belongs to the connection, not to the transaction, so it is always switched off again.
  try {
    db()->exec('SET @hc_erasure = 1');
    db()->delete('report_versions', 'report_id IN (?)', [$reports]);
  } finally { db()->exec('SET @hc_erasure = 0'); }
  foreach (['findings', 'photos', 'measurements', 'answers', 'inspection_rooms', 'sync_ops'] as $table) db()->delete($table, 'inspection_id IN (?)', [$inspections]);
  db()->update('inspections', ['summary' => null, 'returnNote' => null, 'planPhotoId' => null, 'textOverrides' => new \stdClass], 'id IN (?)', [$inspections]);

  db()->update('properties', ['address' => null, 'entranceBell' => null, 'accessPerson' => null, 'parkingNote' => null, 'listingUrl' => null], 'id IN (SELECT property_id FROM requests WHERE id IN (?))', [$requestIds]);
  db()->update('request_events', ['note' => null], 'request_id IN (?)', [$requestIds]);
  db()->update('call_attempts', ['note' => null], 'request_id IN (?)', [$requestIds]);
  db()->update('message_log', ['status' => 'failed'], "request_id IN (?) AND status = 'queued'", [$requestIds]);
  db()->update('message_log', ['recipient' => '', 'subject' => null, 'body' => '', 'error' => null, 'dedupeKey' => null], 'request_id IN (?)', [$requestIds]);
  foreach ($requestIds as $id)
    // Replacing the hash also stops the tracking link.
    db()->update('requests', ['clientNote' => null, 'internalNote' => null, 'cancelReason' => null, 'callTime' => null, 'preferredSlots' => [], 'trackTokenHash' => ERASED . $id], 'id = ?', [$id]);

  // Whole folders: earlier marked copies and interrupted uploads are not in any row.
  foreach ($inspections as $id) storage()->deletePrefix("inspections/$id/");
  foreach ($reports as $id) storage()->deletePrefix("reports/$id/");
  foreach (array_unique(array_filter($keys)) as $key) storage()->delete($key);
}

/** Everything we hold about a client, for a download. No fees, discounts, internal notes or storage paths. */
function exportClient(string $clientId): array {
  $client = db()->get('clients', $clientId, ['name', 'phone', 'email', 'createdAt', 'anonymizedAt']) ?? throw not_found();
  $requests = db()->select('requests', 'client_id = ?', [$clientId], ['id', 'propertyId', 'packageId', 'number', 'status', 'createdAt', 'grossCents', 'vatRateBp', 'preferredSlots', 'asap', 'signingDeadline', 'accessBy', 'callTime', 'contactRole', 'clientNote', 'consentAt', 'consentVersion'], 'ORDER BY created_at');
  return ['exportedAt' => iso(now()), 'client' => $client, 'requests' => array_map(function ($r) {
    $appointments = db()->select('appointments', 'request_id = ?', [$r['id']], ['startsAt', 'endsAt', 'status', 'engineerId'], 'ORDER BY created_at');
    $versions = db()->raw('SELECT r.number, v.version, v.created_at, v.snapshot FROM report_versions v JOIN reports r ON r.id = v.report_id JOIN inspections i ON i.id = r.inspection_id WHERE i.request_id = ? ORDER BY v.version', [$r['id']]);
    return ['status' => STATUS_LABEL[$r['status']]] + array_diff_key($r, ['id' => 1, 'propertyId' => 1, 'packageId' => 1]) + [
      'package' => db()->get('packages', $r['packageId'], ['name']), 'property' => array_diff_key(db()->get('properties', $r['propertyId']), ['id' => 1]),
      'appointments' => array_map(fn($a) => array_diff_key($a, ['engineerId' => 1]) + ['engineer' => db()->get('users', $a['engineerId'], ['name'])], $appointments),
      'messages' => db()->select('message_log', "request_id = ? AND template LIKE 'client.%'", [$r['id']], ['channel', 'recipient', 'subject', 'body', 'status', 'createdAt', 'sentAt'], 'ORDER BY created_at'),
      'reports' => array_map(fn($v) => ['number' => $v['number'], 'version' => $v['version'], 'approvedAt' => \HC\date_utc($v['created_at']), 'content' => withoutKeys(\HC\json_dec($v['snapshot']))], $versions),
    ];
  }, $requests)];
}
function withoutKeys(mixed $v): mixed { if (is_array($v)) { unset($v['storageKey']); return array_map(withoutKeys(...), $v); } return $v; }
