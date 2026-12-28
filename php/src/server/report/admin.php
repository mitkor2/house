<?php
namespace HC\server\report\admin;
use HC\{AppError, V};
use function HC\{db, enqueue, not_found, now};
use function HC\server\audit\audit;
use function HC\server\messaging\notify\flushMessages;
use function HC\server\report\deliver\sendApproved;
use function HC\server\report\links\linkExpiry;
use function HC\server\report\snapshot\{loadDraft, reportDueAt};
use const HC\domain\report\lists\REPORT_VIEWS;

const OPEN = ['in_progress', 'returned', 'submitted', 'in_review', 'approved'];

/** The nominal deadline is the end of the day after the visit, also before a report row exists. */
function dueOf(?array $report, ?\DateTimeInterface $visit): ?\DateTimeImmutable { return $report['dueAt'] ?? ($visit ? reportDueAt($visit) : null); }

function listReports(string $view, ?\DateTimeInterface $now = null): array {
  $now ??= now();
  $order = $view === 'sent' ? 'i.approved_at IS NULL, i.approved_at DESC' : 'i.started_at IS NULL, i.started_at';
  $rows = db()->raw("SELECT i.id, i.started_at, i.submitted_at, q.number, q.status, e.name AS engineer, w.name AS reviewer, p.city, p.district, p.address, r.id AS report_id, r.due_at, r.sent_at
    FROM inspections i JOIN requests q ON q.id = i.request_id JOIN properties p ON p.id = q.property_id JOIN users e ON e.id = i.engineer_id LEFT JOIN users w ON w.id = i.reviewer_id LEFT JOIN reports r ON r.inspection_id = i.id
    WHERE q.status IN (?) ORDER BY $order, i.id LIMIT 200", [REPORT_VIEWS[$view]['statuses']]);
  $newest = [];
  if ($ids = array_filter(array_column($rows, 'report_id'))) foreach (db()->select('report_versions', 'report_id IN (?)', [array_values($ids)], ['reportId', 'version', 'pdfKey'], 'ORDER BY version') as $v) $newest[$v['reportId']] = $v;
  return array_map(function ($r) use ($newest, $now) {
    $i = \HC\DB::typed('inspections', ['started_at' => $r['started_at'], 'submitted_at' => $r['submitted_at']]);
    $report = \HC\DB::typed('reports', ['due_at' => $r['due_at'], 'sent_at' => $r['sent_at']]);
    $due = dueOf($report, $i['startedAt'] ?? $i['submittedAt']);
    $v = $newest[$r['report_id'] ?? ''] ?? null;
    return [
      'inspectionId' => $r['id'], 'number' => $r['number'], 'status' => $r['status'], 'engineer' => $r['engineer'], 'reviewer' => $r['reviewer'],
      'place' => implode(', ', array_filter([$r['city'], $r['district'], $r['address']], fn($x) => $x !== null && $x !== '')),
      'due' => $due, 'sentAt' => $report['sentAt'], 'overdue' => $due && $due < $now && in_array($r['status'], OPEN, true), 'version' => $v['version'] ?? null, 'pdfReady' => isset($v['pdfKey']),
    ];
  }, $rows);
}
/** @return array<string,int> */
function reportCounts(): array {
  $n = array_column(db()->raw('SELECT q.status, COUNT(*) AS n FROM requests q JOIN inspections i ON i.request_id = q.id GROUP BY q.status'), 'n', 'status');
  return array_map(fn($v) => array_sum(array_map(fn($s) => (int) ($n[$s] ?? 0), $v['statuses'])), REPORT_VIEWS);
}
function reportDetail(string $inspectionId): ?array {
  if (!V::safe(V::uuid(), $inspectionId)[0]) return null;
  $i = db()->get('inspections', strtolower($inspectionId), ['id', 'requestId', 'engineerId', 'reviewerId', 'startedAt', 'submittedAt']);
  if (!$i) return null;
  $request = db()->get('requests', $i['requestId'], ['id', 'number', 'status', 'propertyId', 'clientId']);
  $report = db()->one('reports', 'inspection_id = ?', [$i['id']], ['id', 'dueAt', 'sentAt']);
  $versions = $report ? db()->select('report_versions', 'report_id = ?', [$report['id']], ['id', 'version', 'reason', 'createdAt', 'pdfKey', 'approvedById'], 'ORDER BY version DESC') : [];
  $due = dueOf($report, $i['startedAt'] ?? $i['submittedAt']);
  return [
    'id' => $i['id'], 'startedAt' => $i['startedAt'], 'submittedAt' => $i['submittedAt'],
    'engineer' => db()->get('users', $i['engineerId'], ['name']), 'reviewer' => db()->get('users', $i['reviewerId'], ['name']),
    'request' => [
      'id' => $request['id'], 'number' => $request['number'], 'status' => $request['status'],
      'property' => db()->get('properties', $request['propertyId'], ['city', 'district', 'address']), 'client' => db()->get('clients', $request['clientId'], ['name', 'email']),
    ],
    'report' => $report ? $report + ['versions' => $versions, 'links' => db()->select('report_links', 'report_id = ?', [$report['id']], ['id', 'kind', 'label', 'createdAt', 'expiresAt', 'revokedAt', 'openedAt'], 'ORDER BY created_at DESC, id')] : null,
    'due' => $due, 'overdue' => $due && $due < now() && in_array($request['status'], OPEN, true),
    'approver' => \HC\obj($versions ? array_column(db()->select('users', 'id IN (?)', [array_column($versions, 'approvedById')], ['id', 'name']), 'name', 'id') : []),
  ];
}

function storedVersion(string $inspectionId, int $version): array {
  $report = db()->one('reports', 'inspection_id = ?', [$inspectionId], ['id']) ?? throw not_found();
  return db()->one('report_versions', 'report_id = ? AND version = ?', [$report['id'], $version], ['id', 'version', 'pdfKey', 'snapshot']) ?? throw not_found();
}

/** Whether the report is still being worked on; after the approval only the stored versions count. */
function isDraft(string $inspectionId): bool {
  $i = db()->get('inspections', $inspectionId, ['requestId']) ?? throw not_found();
  return !in_array(db()->get('requests', $i['requestId'], ['status'])['status'], ['approved', 'sent', 'closed'], true);
}
/** The draft for a download. The caller has checked requireViewer(). */
function openDraft(string $inspectionId): array {
  if (!isDraft($inspectionId)) throw new AppError(409, 'Докладът вече е одобрен. Изтеглете одобрената версия.', 'not_allowed');
  return loadDraft($inspectionId);
}

/** "Изпрати" for an approved report that waited for an e-mail address. */
function sendReport(array $actor, string $inspectionId, ?string $email): void {
  $ids = db()->tx(function () use ($actor, $inspectionId, $email) {
    $i = db()->get('inspections', $inspectionId, ['requestId']) ?? throw not_found();
    $request = db()->lock('requests', $i['requestId'], ['status', 'clientId']);
    $client = db()->get('clients', $request['clientId'], ['email']);
    $report = db()->one('reports', 'inspection_id = ?', [$inspectionId], ['id']);
    if (!$report || $request['status'] !== 'approved') throw new AppError(409, 'Докладът не чака изпращане.', 'not_allowed');
    if (!(db()->one('report_versions', 'report_id = ?', [$report['id']], ['pdfKey'], 'ORDER BY version DESC')['pdfKey'] ?? null)) throw new AppError(409, 'PDF файлът още се прави. Опитайте след минута.', 'pdf_pending');
    if ($email && $email !== $client['email']) {
      db()->update('clients', ['email' => $email], 'id = ?', [$request['clientId']]);
      audit($actor['id'], 'client.update', 'client', $request['clientId'], ['fields' => ['email']]);
    } elseif (!$email && !$client['email']) throw new AppError(422, 'Въведете имейл на клиента.', 'email_required');
    return sendApproved($report['id'], $actor) ?? throw new AppError(409, 'Докладът не чака изпращане.', 'not_allowed');
  });
  flushMessages($ids);
}
function retryPdf(string $inspectionId): void {
  $report = db()->one('reports', 'inspection_id = ?', [$inspectionId], ['id']);
  $v = $report ? db()->one('report_versions', 'report_id = ?', [$report['id']], ['id', 'pdfKey'], 'ORDER BY version DESC') : null;
  if (!$v || $v['pdfKey']) throw new AppError(409, 'Няма какво да се прави отново.', 'not_allowed');
  enqueue('report.pdf', ['reportVersionId' => $v['id']]);
}
function revokeLink(string $actorId, string $linkId): void {
  if (!db()->update('report_links', ['revokedAt' => now()], 'id = ? AND revoked_at IS NULL', [$linkId])) throw not_found();
  audit($actorId, 'report.link_revoked', 'report_link', $linkId);
}
function extendLink(string $actorId, string $linkId): void {
  $link = db()->get('report_links', $linkId, ['kind', 'reportId', 'revokedAt']);
  if (!$link || $link['revokedAt']) throw not_found();
  $expiresAt = linkExpiry();
  if ($link['kind'] === 'share') {
    // A shared link never outlives the client's own one (D36).
    $own = db()->one('report_links', "report_id = ? AND kind = 'client' AND revoked_at IS NULL AND expires_at > ?", [$link['reportId'], now()], ['expiresAt'], 'ORDER BY expires_at DESC')
      ?? throw new AppError(409, 'Личният линк на клиента не е активен. Първо удължете него.', 'client_link_closed');
    $expiresAt = $own['expiresAt'];
  }
  if (!db()->update('report_links', ['expiresAt' => $expiresAt], 'id = ? AND revoked_at IS NULL', [$linkId])) throw not_found();
  audit($actorId, 'report.link_extended', 'report_link', $linkId);
}
