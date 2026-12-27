<?php
namespace HC\server\inspections\sync;
use HC\{AppError, V};
use function HC\{arr, date_ms, db, iso, log_error, ms, now};
use function HC\domain\checklist\visibility\isApproved;
use function HC\domain\report\build\canonicalJson;
use function HC\server\audit\audit;
use function HC\server\findings\createManualFinding;
use function HC\server\inspections\access\{assertEditable, assertTarget, holds, later, lockStatus, refuse, requireOwnInspection};
use function HC\server\inspections\load\checklistOf;
use function HC\server\inspections\measurements\projectMeasurements;
use function HC\server\inspections\photos\{removePhoto, renderAnnotated, savePhotoEdit};
use function HC\server\inspections\schema\{syncOpSchema, syncRequestSchema};
use function HC\server\workflow\transition\transition;

/** A cleared answer is stored as JSON null; SQL NULL is refused by the column. */
final class JsonNull implements \JsonSerializable { public function jsonSerialize(): mixed { return null; } }

/** Applies device operations in order. Replayed ids return their stored result; failures never stop the rest. @return array{status:string,results:array} */
function syncInspection(string $inspectionId, array $user, mixed $body): array {
  ['id' => $inspectionId, 'requestId' => $requestId] = requireOwnInspection($inspectionId, $user);
  ['deviceId' => $deviceId, 'ops' => $ops] = V::parse(syncRequestSchema(), $body);
  $ctx = ['inspectionId' => $inspectionId, 'user' => $user, 'deviceId' => $deviceId, 'checklist' => checklistOf(db()->get('inspections', $inspectionId, ['checklistVersionId'])['checklistVersionId'])];
  $results = [];
  $status = null;
  foreach ($ops as $raw) {
    [$ok, $op] = V::safe(syncOpSchema(), $raw);
    if (!$ok) {
      $results[] = ['id' => $raw['id'], 'status' => 'refused', 'code' => 'invalid', 'message' => 'Записът не е приет: непознат или грешен формат.'];
      continue;
    }
    try {
      [$status, $results[]] = applyOnce($ctx, $requestId, $op);
    } catch (AppError $e) {
      $results[] = ['id' => $op['id'], 'status' => $e->errorCode === 'retry' ? 'retry' : 'refused', 'code' => $e->errorCode, 'message' => $e->getMessage()];
    } catch (\Throwable $e) {
      log_error('sync operation failed', $e, ['inspectionId' => $inspectionId, 'opId' => $op['id'], 'op' => $op['t']]);
      $results[] = ['id' => $op['id'], 'status' => 'retry', 'code' => 'unexpected', 'message' => 'Сървърът не успя да запише промяната. Ще опитаме отново.'];
    }
  }
  return ['status' => $status ?? db()->get('requests', $requestId, ['status'])['status'], 'results' => $results];
}

/** @return array{0:string,1:array} the request's status and the result of the operation */
function applyOnce(array $ctx, string $requestId, array $op): array {
  // Drawing is slow and must not hold the row lock.
  $draws = $op['t'] === 'photo.update' && isset($op['annotations']) && !db()->get('sync_ops', $op['id'], ['id']);
  $annotatedKey = $draws ? renderAnnotated($ctx['inspectionId'], $op['photoId'], $op['annotations']) : false;
  return db()->tx(function () use ($ctx, $requestId, $op, $annotatedKey) {
    $status = lockStatus($requestId);
    if ($seen = db()->get('sync_ops', $op['id'])) {
      if ($seen['inspectionId'] !== $ctx['inspectionId']) throw refuse('Записът не е приет.');
      return [$status, $seen['result']];
    }
    // Ownership may have changed since the request began.
    if (!holds($ctx['inspectionId'], $ctx['user']['id'])) throw new AppError(404, 'Огледът вече не е при Вас.', 'not_found');
    assertEditable($status, $op['t'] === 'setup');
    if ($op['t'] === 'setup') startVisit($ctx, $requestId, $status, $op['at']);
    $result = ['id' => $op['id']] + apply($ctx, $op, $annotatedKey);
    db()->insert('sync_ops', ['id' => $op['id'], 'inspectionId' => $ctx['inspectionId'], 'result' => $result]);
    return [$status === 'scheduled' ? 'in_progress' : $status, $result];
  });
}
const APPLIED = ['status' => 'applied'];

/** @param string|null|false $annotatedKey see renderAnnotated() */
function apply(array $ctx, array $op, string|null|false $annotatedKey): array {
  $inspectionId = $ctx['inspectionId'];
  switch ($op['t']) {
    case 'setup':
      saveRooms($ctx, $op['rooms']);
      if ($gone = array_diff($op['removedRoomIds'], array_column($op['rooms'], 'id')))
        db()->exec('UPDATE inspection_rooms SET deleted_at = ?, rev = rev + 1 WHERE inspection_id = ? AND deleted_at IS NULL AND id IN (?)', [now(), $inspectionId, $gone]);
      db()->update('inspections', ['context' => $op['context']], 'id = ?', [$inspectionId]);
      return APPLIED;
    case 'room.add':
      saveRooms($ctx, [$op['room']]);
      return APPLIED;
    case 'room.rename':
    case 'room.remove':
      [$column, $value] = $op['t'] === 'room.rename' ? ['name', $op['name']] : ['deleted_at', now()];
      if (!db()->exec("UPDATE inspection_rooms SET $column = ?, rev = rev + 1 WHERE id = ? AND inspection_id = ?", [$value, $op['roomId'], $inspectionId])) throw later('Помещението още не е изпратено.');
      return APPLIED;
    case 'answer':
      return applyAnswer($ctx, $op);
    case 'finding.create':
      assertTarget($ctx['checklist'], $inspectionId, $op['scope'], $op['questionKey']);
      $photoIds = array_values(array_unique($op['photoIds']));
      $present = db()->select('photos', 'id IN (?) AND inspection_id = ?', [$photoIds, $inspectionId], ['id', 'deletedAt']);
      if (count($present) !== count($photoIds)) throw later('Снимките към констатацията още се качват.');
      $live = array_column(array_filter($present, fn($p) => !$p['deletedAt']), 'id');
      createManualFinding(['inspectionId' => $inspectionId, 'photoIds' => array_values(array_intersect($photoIds, $live))] + array_intersect_key($op, array_flip(['id', 'scope', 'questionKey', 'title', 'observed', 'severity'])));
      return APPLIED;
    case 'photo.update':
      if (!savePhotoEdit($inspectionId, $op['photoId'], array_intersect_key($op, ['caption' => 1, 'annotations' => 1]) + ($annotatedKey === false ? [] : ['annotatedKey' => $annotatedKey]))) throw later('Снимката още не е качена.');
      return APPLIED;
    case 'photo.remove':
      if (removePhoto($inspectionId, $op['photoId'])) audit($ctx['user']['id'], 'photo.remove', 'photo', $op['photoId'], ['inspectionId' => $inspectionId]);
      return APPLIED;
  }
  throw new \LogicException($op['t']);
}

/** The first confirmed setup is the start of the visit, at the time it happened on site, even if it is sent hours later. */
function startVisit(array $ctx, string $requestId, string $status, \DateTimeImmutable $happenedAt): void {
  if ($status === 'scheduled') transition($requestId, 'in_progress', $ctx['user']);
  $i = db()->get('inspections', $ctx['inspectionId'], ['startedAt', 'setupConfirmedAt', 'createdAt']);
  $at = date_ms(max(ms($i['createdAt']), min(ms($happenedAt), ms(now()))));
  db()->update('inspections', ['startedAt' => $i['startedAt'] ?? $at, 'setupConfirmedAt' => $i['setupConfirmedAt'] ?? $at], 'id = ?', [$ctx['inspectionId']]);
}

function saveRooms(array $ctx, array $rooms): void {
  $known = array_column(db()->select('inspection_rooms', 'id IN (?)', [array_column($rooms, 'id')], ['id', 'inspectionId', 'kind']), null, 'id');
  foreach ($rooms as $room) {
    $type = arr($ctx['checklist']['rooms'])[$room['kind']] ?? null;
    if (!$type || !isApproved($type)) throw refuse('Този вид помещение не е в чек-листа.');
    $old = $known[$room['id']] ?? null;
    if (!$old) db()->insert('inspection_rooms', $room + ['inspectionId' => $ctx['inspectionId']]);
    elseif ($old['inspectionId'] !== $ctx['inspectionId'] || $old['kind'] !== $room['kind']) throw refuse('Помещението не е прието.');
    else db()->exec('UPDATE inspection_rooms SET name = ?, sort_order = ?, deleted_at = NULL, rev = rev + 1 WHERE id = ?', [$room['name'], $room['sortOrder'], $room['id']]);
  }
}

function applyAnswer(array $ctx, array $op): array {
  $inspectionId = $ctx['inspectionId'];
  ['scope' => $scope, 'questionKey' => $questionKey, 'value' => $value, 'note' => $note] = $op;
  assertTarget($ctx['checklist'], $inspectionId, $scope, $questionKey);
  $row = db()->one('answers', 'inspection_id = ? AND scope = ? AND question_key = ?', [$inspectionId, $scope, $questionKey]);
  // Device clocks drift: never accept a time in the future.
  $written = ['value' => $value ?? new JsonNull, 'note' => $note, 'lastOpId' => $op['id'], 'deviceId' => $ctx['deviceId'], 'answeredAt' => min($op['at'], now())];
  if (!$row) {
    db()->insert('answers', ['inspectionId' => $inspectionId, 'scope' => $scope, 'questionKey' => $questionKey] + $written);
    projectMeasurements($inspectionId, $scope, $questionKey, $value);
    return APPLIED + ['rev' => 1];
  }
  if ($row['note'] === $note && canonicalJson($row['value']) === canonicalJson($value)) {
    // Same content: nothing to overwrite. Remembering the id keeps this device's next write in its chain.
    db()->update('answers', ['lastOpId' => $op['id']], 'id = ?', [$row['id']]);
    return APPLIED + ['rev' => $row['rev']];
  }
  if ($op['baseRev'] !== $row['rev'] && $op['prevOpId'] !== $row['lastOpId'])
    return ['status' => 'conflict', 'theirs' => ['value' => $row['value'], 'note' => $row['note'], 'rev' => $row['rev'], 'answeredAt' => iso($row['answeredAt'])]];

  db()->update('answers', $written + ['rev' => $row['rev'] + 1], 'id = ?', [$row['id']]);
  projectMeasurements($inspectionId, $scope, $questionKey, $value);
  return APPLIED + ['rev' => $row['rev'] + 1];
}
