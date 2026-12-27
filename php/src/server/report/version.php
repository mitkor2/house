<?php
namespace HC\server\report\version;
use HC\AppError;
use function HC\{db, js_trim, json_dec, not_found, now};
use function HC\domain\report\build\canonicalJson;
use function HC\server\audit\audit;
use function HC\server\report\snapshot\{loadReportSnapshot, reportDueAt};
use const HC\domain\findings\FORBIDDEN_WORDS;

/** First text from the inspection with a word the company never uses (D37). Answers, captions and room names come from the device unchecked. */
function forbiddenText(array $s): ?string {
  $find = function (mixed $v) use (&$find): ?string {
    if (is_string($v)) return preg_match(FORBIDDEN_WORDS, $v) ? mb_substr($v, 0, 200) : null;
    if (is_array($v)) foreach ($v as $x) if (($hit = $find($x)) !== null) return $hit;
    return null;
  };
  return $find([$s['findings'], $s['notes'], $s['rooms'], $s['measurements'], $s['inventory'], $s['notChecked'], $s['plan']]);
}

/**
 * Called by the approve action in the same transaction as in_review -> approved. Caller enqueues 'report.pdf' after commit.
 * The confirmed summary and the recommendations must already be saved. From the second version on a reason is required.
 * @param array $a {inspectionId, approvedById, reason} @return array{reportVersionId:string,version:int}
 */
function createReportVersion(array $a): array {
  return db()->tx(function () use ($a) {
    $i = db()->lock('inspections', $a['inspectionId'], ['engineerId', 'requestId', 'startedAt', 'submittedAt', 'summary', 'summaryConfirmedAt']) ?? throw not_found();
    $request = db()->get('requests', $i['requestId'], ['number', 'status']);
    if ($i['engineerId'] === $a['approvedById']) throw new AppError(403, 'Не може да проверявате или одобрявате собствен оглед.', 'own_inspection');
    if ($request['status'] !== 'in_review' && $request['status'] !== 'approved') throw new AppError(409, 'Докладът не е на проверка.', 'not_allowed');
    if (js_trim($i['summary'] ?? '') === '' || !$i['summaryConfirmedAt']) throw new AppError(422, 'Напишете или потвърдете обобщението.', 'summary_required');

    $report = db()->one('reports', 'inspection_id = ?', [$a['inspectionId']], ['id'])
      ?? db()->insert('reports', ['inspectionId' => $a['inspectionId'], 'number' => $request['number'], 'dueAt' => reportDueAt($i['startedAt'] ?? $i['submittedAt'] ?? now())]);
    $version = 1 + (db()->one('report_versions', 'report_id = ?', [$report['id']], ['version'], 'ORDER BY version DESC')['version'] ?? 0);
    $reason = js_trim($a['reason'] ?? '') ?: null;
    if ($version > 1 && $reason === null) throw new AppError(422, 'Напишете причина за новата версия.', 'reason_required');

    $approver = db()->get('users', $a['approvedById'], ['name']) ?? throw not_found();
    $snapshot = loadReportSnapshot($a['inspectionId'], ['version' => $version, 'versionReason' => $version > 1 ? $reason : null, 'issuedAt' => now(), 'reviewerName' => $approver['name']]);
    foreach ($snapshot['findings'] as $f) if ($f['recommendation'] === '') throw new AppError(422, "Липсва препоръка: {$f['room']}, {$f['title']}.", 'recommendation_required');

    $unwanted = forbiddenText($snapshot);
    if ($unwanted !== null) throw new AppError(422, "Не използваме думите „сертифициран“, „гарантираме“ и „патентован“. Поправете текста или върнете огледа на инженера: „{$unwanted}“.", 'forbidden_word');

    $json = canonicalJson($snapshot);
    $row = db()->insert('report_versions', ['reportId' => $report['id'], 'version' => $version, 'snapshot' => json_dec($json), 'snapshotSha' => hash('sha256', $json), 'reason' => $reason, 'approvedById' => $a['approvedById']]);
    audit($a['approvedById'], 'report.version', 'report', $report['id'], ['version' => $version, 'reportVersionId' => $row['id']]);
    return ['reportVersionId' => $row['id'], 'version' => $version];
  });
}
