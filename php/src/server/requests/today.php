<?php
namespace HC\server\requests\today;
use function HC\{date_utc, db, now};
use function HC\domain\time\{sofiaDay, sofiaToday, toSofia};
use function HC\server\requests\list\{countRequests, requestRows};

const LIMIT = 50;
const JOINS = 'LEFT JOIN inspections i ON i.request_id = q.id LEFT JOIN reports r ON r.inspection_id = i.id';

/** Adds the last call and the inspection to list rows. */
function withProgress(array $rows): array {
  $ids = array_column($rows, 'id');
  $calls = $inspections = [];
  foreach (db()->raw('SELECT request_id, outcome, created_at FROM call_attempts WHERE request_id IN (?) ORDER BY created_at', [$ids]) as $c) $calls[$c['request_id']] = [['outcome' => $c['outcome'], 'createdAt' => date_utc($c['created_at'])]];
  foreach (db()->raw('SELECT i.id, i.request_id, i.submitted_at, r.id AS report_id, r.due_at FROM inspections i LEFT JOIN reports r ON r.inspection_id = i.id WHERE i.request_id IN (?)', [$ids]) as $i)
    $inspections[$i['request_id']] = ['id' => $i['id'], 'submittedAt' => $i['submitted_at'] ? date_utc($i['submitted_at']) : null, 'report' => $i['report_id'] ? ['dueAt' => $i['due_at'] ? date_utc($i['due_at']) : null] : null];
  return array_map(fn($r) => $r + ['calls' => $calls[$r['id']] ?? [], 'inspection' => $inspections[$r['id']] ?? null], $rows);
}
function loadToday(?\DateTimeImmutable $now = null): array {
  $now ??= now();
  ['start' => $start, 'end' => $end] = sofiaDay(sofiaToday($now));
  $yesterday = toSofia($start)->modify('-1 day');
  $find = function (string $where, array $params, string $order) {
    // Joined 1:1, so the counting stays right.
    $n = (int) db()->raw('SELECT COUNT(*) AS n FROM requests q ' . JOINS . " WHERE $where", $params)[0]['n'];
    return ['rows' => withProgress(requestRows(JOINS . " WHERE $where ORDER BY $order LIMIT " . LIMIT, $params)), 'total' => $n];
  };
  $visits = db()->raw("SELECT a.id, a.request_id, a.starts_at, a.ends_at, u.name FROM appointments a JOIN users u ON u.id = a.engineer_id WHERE a.status = 'active' AND a.starts_at >= ? AND a.starts_at < ? ORDER BY a.starts_at", [$start, $end]);
  $requests = array_column(requestRows('WHERE q.id IN (?)', [array_column($visits, 'request_id')]), null, 'id');
  return [
    'fresh' => $find("q.status = 'new' AND q.call_at IS NULL AND q.needs_decision = 0", [], 'q.created_at'),
    // A promised hour counts also for booked visits; tomorrow's promises wait for tomorrow.
    'calls' => $find("q.needs_decision = 0 AND ((q.status IN ('new', 'calling', 'no_answer', 'scheduled') AND q.call_at < ?) OR (q.status IN ('calling', 'no_answer') AND q.call_at IS NULL))", [$end], 'q.call_at IS NULL, q.call_at, q.created_at'),
    'visits' => array_map(fn($a) => ['id' => $a['id'], 'startsAt' => date_utc($a['starts_at']), 'endsAt' => date_utc($a['ends_at']), 'engineer' => ['name' => $a['name']], 'request' => $requests[$a['request_id']]], $visits),
    'reviews' => $find("q.status IN ('submitted', 'in_review')", [], 'i.submitted_at IS NULL, i.submitted_at'),
    // The report is due by the end of the day after the visit, unless a due time is set on it (domain/requests reportDue).
    'overdue' => $find("q.status IN ('scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved') AND (r.due_at < ? OR (r.due_at IS NULL AND EXISTS (SELECT 1 FROM appointments a WHERE a.request_id = q.id AND a.status = 'active' AND a.starts_at < ?)))", [$now, $yesterday], 'q.created_at'),
    'decisions' => $find('q.needs_decision = 1 AND q.status IN (?)', [\HC\domain\requests\BEFORE_APPROVAL], 'q.updated_at'),
  ];
}
