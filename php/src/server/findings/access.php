<?php
namespace HC\server\findings\access;
use HC\AppError;
use function HC\{db, forbidden, log_error, not_found};
use function HC\server\findings\lockInspection;
use const HC\domain\workflow\{ENGINEER_EDITS, TRANSITION_ERROR_LABEL};

function wrongState(): AppError { return new AppError(409, 'Огледът вече не е в състояние, в което може да го променяте. Презаредете страницата.', 'wrong_state'); }
/** The inspection with 'request' {number, status, trackTokenHash}. */
function find(string $id): array {
  $i = db()->get('inspections', $id, ['id', 'requestId', 'engineerId', 'reviewerId', 'setupConfirmedAt', 'startedAt', 'summary', 'summaryConfirmedAt', 'planPhotoId']) ?? throw not_found();
  return $i + ['request' => db()->get('requests', $i['requestId'], ['number', 'status', 'trackTokenHash'])];
}
/** The engineer's own inspection, locked, while it may be edited. Anyone else gets 404. Call it inside db()->tx(). */
function engineerEdits(array $user, string $inspectionId): array {
  ownInspection($user, $inspectionId);
  lockInspection($inspectionId);
  $i = find($inspectionId);
  if ($i['engineerId'] !== $user['id']) throw not_found();
  if (!in_array($i['request']['status'], ENGINEER_EDITS, true)) throw wrongState();
  return $i;
}
function ownInspection(array $user, string $inspectionId): array {
  $i = find($inspectionId);
  if ($i['engineerId'] !== $user['id'] || !in_array('engineer', $user['roles'], true)) throw not_found();
  return $i;
}
/** Locked, in one of $statuses, and never the user's own inspection. $assigned also requires that this person is the one reviewing. */
function reviewerEdits(array $user, string $inspectionId, array $statuses = ['in_review'], bool $assigned = true): array {
  if (!array_intersect(['reviewer', 'admin'], $user['roles'])) throw forbidden();
  lockInspection($inspectionId);
  $i = find($inspectionId);
  if ($i['engineerId'] === $user['id']) throw new AppError(403, TRANSITION_ERROR_LABEL['own_inspection'], 'own_inspection');
  if (!in_array($i['request']['status'], $statuses, true)) throw wrongState();
  if ($assigned && $i['reviewerId'] !== $user['id']) throw new AppError(409, 'Проверката е поета от друг човек. Поемете я, за да продължите.', 'not_assigned');
  return $i;
}
/** Queueing must not undo or hide a committed change; cron picks up what was lost. */
function afterCommit(callable $fn): void {
  try { $fn(); } catch (\Throwable $e) { log_error('enqueue after commit failed', $e); }
}
