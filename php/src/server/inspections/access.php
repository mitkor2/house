<?php
namespace HC\server\inspections\access;
use HC\{AppError, V};
use function HC\{db, from_std, not_found, req};
use function HC\domain\sync\{findQuestion, lockedMessage};
use const HC\domain\sync\{ACCEPTS_SETUP, EDITABLE};
use const HC\domain\workflow\REVIEWABLE;

function isUuid(mixed $id): bool { return V::safe(V::uuid(), $id)[0]; }

/** Before the visit starts the appointment decides whose it is: it may have moved to a colleague after the first opening. */
const HELD_BY = "i.id = ? AND i.engineer_id = ? AND (r.status <> 'scheduled' OR EXISTS (SELECT 1 FROM appointments a WHERE a.request_id = r.id AND a.status = 'active' AND a.engineer_id = i.engineer_id))";
/** @return ?array{id:string,requestId:string} */
function held(string $inspectionId, string $userId): ?array {
  $r = db()->raw('SELECT i.id, i.request_id FROM inspections i JOIN requests r ON r.id = i.request_id WHERE ' . HELD_BY, [$inspectionId, $userId])[0] ?? null;
  return $r ? ['id' => $r['id'], 'requestId' => $r['request_id']] : null;
}
function holds(string $inspectionId, string $userId): bool { return held($inspectionId, $userId) !== null; }

/** Only the engineer who holds the inspection. Everyone else, admins included, gets 404. @return array{id:string,requestId:string} */
function requireOwnInspection(string $inspectionId, array $user): array {
  return (isUuid($inspectionId) && in_array('engineer', $user['roles'], true) ? held(strtolower($inspectionId), $user['id']) : null) ?? throw not_found();
}
/** Serialises device writes with each other and with transition(), which locks the same row. */
function lockStatus(string $requestId): string { return (db()->lock('requests', $requestId, ['status']) ?? throw not_found())['status']; }
function assertEditable(string $status, bool $isSetup = false): void {
  if (!in_array($status, ACCEPTS_SETUP, true)) throw new AppError(409, lockedMessage($status), 'locked');
  if (!$isSetup && !in_array($status, EDITABLE, true)) throw later('Първо се изпраща потвърдената настройка на огледа.');
}
/** Photos, drafts and versions: the assigned engineer, admins, and reviewers once the inspection was handed in. */
function requireViewer(string $inspectionId, array $user): void {
  $i = isUuid($inspectionId) ? db()->raw('SELECT i.engineer_id, r.status FROM inspections i JOIN requests r ON r.id = i.request_id WHERE i.id = ?', [strtolower($inspectionId)])[0] ?? null : null;
  if (!$i || !($i['engineer_id'] === $user['id'] || in_array('admin', $user['roles'], true) || (in_array('reviewer', $user['roles'], true) && in_array($i['status'], REVIEWABLE, true)))) throw not_found();
}
function too_large(): AppError { return new AppError(413, 'Файлът или заявката са твърде големи.', 'too_large'); }
function unreadable(): AppError { return new AppError(400, 'Заявката не може да се прочете.', 'invalid'); }
/** Reads a body without ever holding more than $max bytes. */
function readLimited(int $max): string {
  try { return req()->body($max); } catch (AppError) { throw too_large(); }
}
/** What a device sends. NUL and halves of surrogate pairs are taken out: the database cannot store them, and one would hold back everything after it. */
function readJson(string $text): mixed {
  $text = preg_replace_callback('/\\\\(?:u[dD][89abAB][0-9a-fA-F]{2}\\\\u[dD][c-fC-F][0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/s', fn($m) => strlen($m[0]) !== 6 ? $m[0] : (strcasecmp($m[0], '\u0000') === 0 ? '' : (preg_match('/^..d[89a-f]/i', $m[0]) ? '\ufffd' : $m[0])), $text);
  try { return from_std(json_decode($text ?? '', false, 512, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE)); } catch (\JsonException) { throw unreadable(); }
}

/** The operation is fine but something it needs has not arrived yet. */
function later(string $message): AppError { return new AppError(409, $message, 'retry'); }
function refuse(string $message): AppError { return new AppError(422, $message, 'invalid'); }

/** The scope is 'general' or a room of this inspection, and the question is asked there in the pinned version. */
function assertTarget(array $checklist, string $inspectionId, string $scope, ?string $questionKey): void {
  $kind = null;
  // A room removed on another device still accepts its answers: they stay stored and hidden.
  if ($scope !== 'general') $kind = (db()->one('inspection_rooms', 'id = ? AND inspection_id = ?', [$scope, $inspectionId], ['kind']) ?? throw later('Помещението още не е изпратено.'))['kind'];
  if ($questionKey !== null && !findQuestion($checklist, $kind, $questionKey)) throw refuse('Този въпрос не е в чек-листа на огледа.');
}
