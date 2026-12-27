<?php
namespace HC\server\requests\calls;
use HC\AppError;
use function HC\{db, js_trim, now};
use function HC\server\audit\audit;
use function HC\server\messaging\notify\flushMessages;
use function HC\server\requests\access\{assertAdmin, lockRequest};
use function HC\server\scheduling\appointments\cancelActiveAppointment;
use function HC\server\workflow\transition\transition;
use const HC\domain\requests\{BEFORE_APPROVAL, NO_ANSWER_LIMIT, TO_CALL};

/**
 * Writes one attempt and moves the request accordingly. The row lock makes parallel callers queue up, so every
 * attempt counts; `attemptId` comes from the screen, so a double tap or a retry is written once.
 * @param array $a {requestId, attemptId, outcome, callbackAt?, note?, actor}
 * @return array {noAnswerCount, needsDecision}
 */
function recordCall(array $a): array {
  assertAdmin($a['actor']);
  $note = js_trim($a['note'] ?? '') ?: null;
  [$result, $messages] = db()->tx(function () use ($a, $note) {
    [$id, $outcome, $actor] = [$a['requestId'], $a['outcome'], $a['actor']];
    lockRequest($id);
    $r = db()->get('requests', $id, ['status', 'noAnswerCount', 'needsDecision']);
    if ($done = db()->get('call_attempts', $a['attemptId'], ['requestId'])) {
      if ($done['requestId'] !== $id) throw new AppError(409, 'Обновете страницата и опитайте отново.');
      return [['noAnswerCount' => $r['noAnswerCount'], 'needsDecision' => $r['needsDecision']], []];
    }
    if (!in_array($r['status'], BEFORE_APPROVAL, true)) throw new AppError(409, 'По тази заявка вече не се записват обаждания.', 'not_allowed');
    if ($outcome === 'declined' && !$note) throw new AppError(422, 'Напишете причина.', 'note_required');
    $callbackAt = $outcome === 'call_later' ? $a['callbackAt'] ?? null : null;
    if ($outcome === 'call_later') {
      if (!$callbackAt || $callbackAt <= now()) throw new AppError(422, 'Изберете час, който още не е минал.', 'callback_invalid');
      if ($callbackAt > now()->modify('+90 days')) throw new AppError(422, 'Изберете дата в следващите 3 месеца.', 'callback_invalid');
    }
    db()->insert('call_attempts', ['id' => $a['attemptId'], 'requestId' => $id, 'actorId' => $actor['id'], 'outcome' => $outcome, 'callbackAt' => $callbackAt, 'note' => $note]);
    if ($outcome === 'declined') return [['noAnswerCount' => $r['noAnswerCount'], 'needsDecision' => false], cancelInTx($id, $note, $actor)];

    $toCall = in_array($r['status'], TO_CALL, true);
    $noAnswer = $outcome === 'no_answer';
    // A conversation starts the count again; agreeing on a later call keeps it but settles the open decision.
    $count = $outcome === 'talked' ? 0 : $r['noAnswerCount'] + ($noAnswer && $toCall ? 1 : 0);
    $needsDecision = $noAnswer && ($r['needsDecision'] || ($toCall && $count >= NO_ANSWER_LIMIT));
    $result = ['noAnswerCount' => $count, 'needsDecision' => $needsDecision];
    $data = $result + ['callAt' => $callbackAt];

    // Calls about a visit that is already booked are recorded without moving the request.
    $status = $r['status'];
    if ($status === 'new' || ($status === 'no_answer' && !$noAnswer)) {
      transition($id, 'calling', $actor);
      $status = 'calling';
    }
    if ($noAnswer && $status === 'calling') transition($id, 'no_answer', $actor, null, $data);
    else db()->update('requests', $data, 'id = ?', [$id]);
    return [$result, []];
  });
  flushMessages($messages);
  return $result;
}
/** Allowed from every state before approval; frees the engineer's hour in the same transaction. @param array $a {requestId, reason, actor} */
function cancelRequest(array $a): void {
  assertAdmin($a['actor']);
  flushMessages(db()->tx(fn() => cancelInTx($a['requestId'], $a['reason'], $a['actor'])));
}
/** The agreed hour falls through but the client still wants a visit. @param array $a {requestId, reason, actor} */
function returnToCalling(array $a): void {
  assertAdmin($a['actor']);
  flushMessages(db()->tx(function () use ($a) {
    transition($a['requestId'], 'calling', $a['actor'], $a['reason'], ['noAnswerCount' => 0, 'needsDecision' => false, 'callAt' => null]);
    return cancelActiveAppointment($a['requestId']);
  }));
}
function cancelInTx(string $requestId, string $reason, array $actor): array {
  $reason = js_trim($reason);
  transition($requestId, 'cancelled', $actor, $reason, ['cancelReason' => $reason, 'needsDecision' => false, 'callAt' => null]);
  return cancelActiveAppointment($requestId);
}
/** An admin looked at the case and keeps trying: it leaves „За решение“ and the count starts again. @param array $a {requestId, actor} */
function resumeCalling(array $a): void {
  assertAdmin($a['actor']);
  db()->tx(function () use ($a) {
    lockRequest($a['requestId']);
    if (!db()->get('requests', $a['requestId'], ['needsDecision'])['needsDecision']) return;
    db()->update('requests', ['needsDecision' => false, 'noAnswerCount' => 0], 'id = ?', [$a['requestId']]);
    audit($a['actor']['id'], 'request.keep_calling', 'request', $a['requestId']);
  });
}
/** The client has the report and nothing is pending. @param array $a {requestId, actor} */
function closeRequest(array $a): void {
  assertAdmin($a['actor']);
  db()->tx(fn() => transition($a['requestId'], 'closed', $a['actor']));
}
