<?php
namespace HC\server\workflow\transition;
use HC\AppError;
use function HC\{db, js_trim, not_found};
use function HC\domain\workflow\checkTransition;
use function HC\server\audit\audit;
use const HC\domain\workflow\TRANSITION_ERROR_LABEL;

/**
 * The only way to change requests.status. Call it inside db()->tx(). Locks the row, checks role and conditions, writes history.
 * @param ?array $actor {id, roles}; null = the system
 * @param array $data written in the same update
 * @return array the request row after the change
 */
function transition(string $requestId, string $to, ?array $actor, ?string $note = null, array $data = []): array {
  return db()->tx(function () use ($requestId, $to, $actor, $note, $data) {
    $request = db()->lock('requests', $requestId) ?? throw not_found();
    $inspection = db()->one('inspections', 'request_id = ?', [$requestId], ['id', 'engineerId']);
    $active = db()->one('appointments', "request_id = ? AND status = 'active'", [$requestId], ['engineerId']);
    $error = checkTransition($request['status'], $to, [
      'actor' => $actor, 'engineerId' => $inspection['engineerId'] ?? $active['engineerId'] ?? null, 'note' => $note, 'hasActiveAppointment' => $active !== null,
      'hasApprovedVersion' => $inspection && db()->raw('SELECT 1 FROM report_versions v JOIN reports r ON r.id = v.report_id WHERE r.inspection_id = ? LIMIT 1', [$inspection['id']]) !== [],
    ]);
    if ($error) throw new AppError($error === 'forbidden' || $error === 'own_inspection' ? 403 : 409, TRANSITION_ERROR_LABEL[$error], $error);
    db()->update('requests', ['status' => $to] + $data, 'id = ?', [$requestId]);
    db()->insert('request_events', ['requestId' => $requestId, 'actorId' => $actor['id'] ?? null, 'fromStatus' => $request['status'], 'toStatus' => $to, 'note' => js_trim($note ?? '') ?: null]);
    audit($actor['id'] ?? null, 'request.transition', 'request', $requestId, ['from' => $request['status'], 'to' => $to]);
    return db()->get('requests', $requestId);
  });
}
