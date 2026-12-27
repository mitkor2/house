<?php
namespace HC\server\review;
use HC\{AppError, V};
use function HC\{db, enqueue, forbidden, js_trim, not_found, now};
use function HC\domain\findings\countSentences;
use function HC\server\audit\audit;
use function HC\server\findings\access\{afterCommit, reviewerEdits};
use function HC\server\findings\edit\clientText;
use function HC\server\inspections\submit\{findingsWhere, quoteTitles};
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\report\version\createReportVersion;
use function HC\server\requests\access\{erased, isErased};
use function HC\server\workflow\transition\transition;
use const HC\domain\findings\SUMMARY_MAX_SENTENCES;
use const HC\domain\workflow\REVIEWABLE;

const REOPENABLE = ['approved', 'sent', 'closed'];
function parseReason(string $reason): string { return V::parse(V::obj(['reason' => V::str()->trim()->min(3, 'Напишете причина.')->max(2000)]), ['reason' => $reason])['reason']; }

/** Never lists the user's own inspections. */
function reviewQueue(array $user, array $statuses, int $take = 100): array {
  $dir = in_array('submitted', $statuses, true) ? 'IS NULL, i.submitted_at' : 'IS NOT NULL, i.submitted_at DESC';
  $rows = db()->raw("SELECT i.id, i.submitted_at, i.reviewer_id, e.name AS engineer, w.name AS reviewer, r.id AS report_id, r.due_at, q.number, q.status, p.type, p.city, p.district
    FROM inspections i JOIN requests q ON q.id = i.request_id JOIN properties p ON p.id = q.property_id JOIN users e ON e.id = i.engineer_id LEFT JOIN users w ON w.id = i.reviewer_id LEFT JOIN reports r ON r.inspection_id = i.id
    WHERE i.engineer_id <> ? AND q.status IN (?) ORDER BY i.submitted_at $dir, i.id LIMIT " . $take, [$user['id'], $statuses]);
  $findings = [];
  foreach (db()->raw("SELECT inspection_id, severity FROM findings WHERE active = 1 AND severity IN ('red', 'yellow') AND inspection_id IN (?)", [array_column($rows, 'id')]) as $f) $findings[$f['inspection_id']][] = ['severity' => $f['severity']];
  return array_map(fn($r) => [
    'id' => $r['id'], 'submittedAt' => \HC\DB::typed('inspections', ['submitted_at' => $r['submitted_at']])['submittedAt'], 'reviewerId' => $r['reviewer_id'],
    'engineer' => ['name' => $r['engineer']], 'reviewer' => $r['reviewer'] === null ? null : ['name' => $r['reviewer']],
    'report' => $r['report_id'] ? \HC\DB::typed('reports', ['due_at' => $r['due_at']]) : null,
    'request' => ['number' => $r['number'], 'status' => $r['status'], 'property' => ['type' => $r['type'], 'city' => $r['city'], 'district' => $r['district']]],
    'findings' => $findings[$r['id']] ?? [],
  ], $rows);
}
/** 404 for the user's own inspection and for one that has not been submitted yet. */
function assertCanOpenReview(array $user, string $inspectionId): void {
  if (!in_array('reviewer', $user['roles'], true) && !in_array('admin', $user['roles'], true)) throw forbidden();
  $i = db()->raw('SELECT i.engineer_id, q.status FROM inspections i JOIN requests q ON q.id = i.request_id WHERE i.id = ?', [$inspectionId])[0] ?? null;
  if (!$i || $i['engineer_id'] === $user['id'] || !in_array($i['status'], REVIEWABLE, true)) throw not_found();
}

/** Starts the review of a submitted inspection, or takes over one that somebody else started. */
function startReview(array $user, string $inspectionId): void {
  db()->tx(function () use ($user, $inspectionId) {
    $i = reviewerEdits($user, $inspectionId, ['submitted', 'in_review'], false);
    $mine = $i['reviewerId'] === $user['id'];
    if ($i['request']['status'] === 'submitted') transition($i['requestId'], 'in_review', $user);
    elseif (!$mine) audit($user['id'], 'review.take_over', 'inspection', $inspectionId, ['from' => $i['reviewerId']]);
    db()->update('inspections', ['reviewerId' => $user['id']] + ($mine ? [] : ['summaryConfirmedAt' => null]), 'id = ?', [$inspectionId]);
  });
}

function saveSummary(array $user, string $inspectionId, string $raw, bool $confirm): void {
  $text = clientText(1200, 'Напишете обобщение.')->refine(fn($s) => countSentences($s) <= SUMMARY_MAX_SENTENCES, 'Обобщението е до три изречения.');
  $summary = V::parse(V::obj(['summary' => $text]), ['summary' => $raw])['summary'];
  db()->tx(function () use ($user, $inspectionId, $summary, $confirm) {
    reviewerEdits($user, $inspectionId);
    db()->update('inspections', ['summary' => $summary, 'summaryConfirmedAt' => $confirm ? now() : null], 'id = ?', [$inspectionId]);
    audit($user['id'], $confirm ? 'review.summary_confirmed' : 'review.summary_saved', 'inspection', $inspectionId);
  });
}

function returnToEngineer(array $user, string $inspectionId, string $rawNote): void {
  $text = parseReason($rawNote);
  $messages = db()->tx(function () use ($user, $inspectionId, $text) {
    $i = reviewerEdits($user, $inspectionId);
    transition($i['requestId'], 'returned', $user, $text);
    db()->update('inspections', ['returnNote' => $text, 'summaryConfirmedAt' => null], 'id = ?', [$inspectionId]);
    return notify(['type' => 'inspection.returned', 'inspectionId' => $inspectionId]);
  });
  afterCommit(fn() => flushMessages($messages));
}

/** Everything that still stops approval, in words for the reviewer. @return list<string> */
function approvalBlockers(string $inspectionId): array {
  $i = db()->get('inspections', $inspectionId, ['summary', 'summaryConfirmedAt']) ?? throw not_found();
  $noText = findingsWhere($inspectionId, ['red', 'yellow'], 'no_recommendation');
  $noPhoto = findingsWhere($inspectionId, ['red'], 'no_photo');
  return [
    ...(js_trim($i['summary'] ?? '') !== '' && $i['summaryConfirmedAt'] ? [] : ['Обобщението не е потвърдено.']),
    ...($noText ? ['Няма препоръка: ' . quoteTitles($noText) . '.'] : []),
    ...($noPhoto ? ['Червена констатация без снимка и без причина: ' . quoteTitles($noPhoto) . '.'] : []),
  ];
}

/** The one place where a report becomes final. All conditions are checked here, whatever the screen allowed. */
function approveInspection(array $user, string $inspectionId): void {
  $made = db()->tx(function () use ($user, $inspectionId) {
    $i = reviewerEdits($user, $inspectionId);
    $blockers = approvalBlockers($inspectionId);
    if ($blockers) throw new AppError(409, implode(' ', $blockers), 'not_ready');
    // A correction carries the reason it was reopened for into the new version (D17).
    $reopened = db()->one('request_events', "request_id = ? AND to_status = 'in_review' AND from_status IN ('approved', 'sent', 'closed')", [$i['requestId']], ['note'], 'ORDER BY created_at DESC');
    transition($i['requestId'], 'approved', $user);
    db()->update('inspections', ['approvedAt' => now()], 'id = ?', [$inspectionId]);
    return createReportVersion(['inspectionId' => $inspectionId, 'approvedById' => $user['id'], 'reason' => $reopened['note'] ?? null]);
  });
  $id = $made['reportVersionId'];
  afterCommit(fn() => enqueue('report.pdf', ['reportVersionId' => $id], singletonKey: $id));
}

/** Correction after approval: back to review with a reason; approving again makes a new version and keeps the old one. */
function reopenForCorrection(array $user, string $inspectionId, string $rawReason): void {
  // Printed in the new version, so it follows the rules for client text.
  $reason = V::parse(V::obj(['reason' => clientText(2000, 'Напишете причина.')]), ['reason' => parseReason($rawReason)])['reason'];
  db()->tx(function () use ($user, $inspectionId, $reason) {
    $i = reviewerEdits($user, $inspectionId, REOPENABLE, false);
    if (isErased($i['request'])) throw erased();
    transition($i['requestId'], 'in_review', $user, $reason);
    db()->update('inspections', ['reviewerId' => $user['id'], 'approvedAt' => null, 'summaryConfirmedAt' => null], 'id = ?', [$inspectionId]);
  });
}
