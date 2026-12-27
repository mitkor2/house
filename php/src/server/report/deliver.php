<?php
namespace HC\server\report\deliver;
use HC\AppError;
use function HC\{db, not_found, now};
use function HC\server\audit\audit;
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\requests\access\{erased, isErased};
use function HC\server\workflow\transition\transition;

/** The request behind a report, locked. */
function requestOf(string $reportId, array $fields): array {
  $r = db()->raw('SELECT i.request_id FROM reports r JOIN inspections i ON i.id = r.inspection_id WHERE r.id = ?', [$reportId])[0] ?? throw not_found();
  $request = db()->lock('requests', $r['request_id'], ['id', 'clientId', 'status', ...$fields]);
  $request['email'] = db()->get('clients', $request['clientId'], ['email'])['email'];
  return $request;
}

/** approved -> sent and the client's message, in one transaction. Returns null when there is nothing to do. Call it inside db()->tx(). */
function sendApproved(string $reportId, ?array $actor): ?array {
  $request = requestOf($reportId, []);
  $newest = db()->one('report_versions', 'report_id = ?', [$reportId], ['id', 'pdfKey', 'createdAt'], 'ORDER BY version DESC');
  if ($request['status'] !== 'approved' || !$request['email'] || !($newest['pdfKey'] ?? null)) return null;
  transition($request['id'], 'sent', $actor);
  // Everything up to this version becomes visible for the client, so never earlier than the version itself.
  db()->update('reports', ['sentAt' => max(now(), $newest['createdAt'])], 'id = ?', [$reportId]);
  return notify(['type' => 'report.ready', 'reportVersionId' => $newest['id']]);
}

/** Sends the message once more for a report the client already has. */
function resendReport(string $reportId, string $actorId): void {
  $ids = db()->tx(function () use ($reportId, $actorId) {
    $sentAt = (db()->get('reports', $reportId, ['sentAt']) ?? throw not_found())['sentAt'];
    $request = requestOf($reportId, ['trackTokenHash']);
    if (isErased($request)) throw erased();
    if (!$sentAt || ($request['status'] !== 'sent' && $request['status'] !== 'closed')) throw new AppError(409, 'Докладът още не е изпратен.', 'not_sent');
    if (!$request['email']) throw new AppError(422, 'Клиентът няма имейл.', 'email_required');
    $v = db()->one('report_versions', 'report_id = ? AND pdf_key IS NOT NULL AND created_at <= ?', [$reportId, $sentAt], ['id'], 'ORDER BY version DESC') ?? throw not_found();
    // The dedupe key stops job retries from repeating a sent message; a person asking again is not a retry.
    db()->update('message_log', ['dedupeKey' => null], "request_id = ? AND status = 'sent' AND dedupe_key LIKE ?", [$request['id'], "report.ready:{$v['id']}%"]);
    audit($actorId, 'report.resend', 'report', $reportId);
    return notify(['type' => 'report.ready', 'reportVersionId' => $v['id']]);
  });
  flushMessages($ids);
}
