<?php
namespace HC\server\report\pdf_job;
use function HC\{db, log_line, uuid};
use function HC\server\messaging\notify\flushMessages;
use function HC\server\report\deliver\sendApproved;
use function HC\server\report\pdf\renderPdf;
use function HC\server\storage\storage;

/**
 * Job 'report.pdf'. Safe to run again at any point: the PDF is stored once, the client is notified once.
 * Without a client e-mail the request stays "approved" and the admin sends it from /admin/reports.
 */
function renderReportPdf(string $reportVersionId): void {
  $v = db()->get('report_versions', $reportVersionId, ['reportId', 'version', 'snapshot', 'pdfKey']);
  if (!$v) { log_line('warn', 'report version is gone', ['reportVersionId' => $reportVersionId]); return; }
  if (!$v['pdfKey']) {
    $pdf = renderPdf($v['snapshot']);
    // A random part: a parallel run must not replace bytes whose hash is already recorded.
    $pdfKey = "reports/{$v['reportId']}/v{$v['version']}-" . uuid() . '.pdf';
    storage()->put($pdfKey, $pdf, 'application/pdf');
    if (!db()->update('report_versions', ['pdfKey' => $pdfKey, 'pdfSha' => hash('sha256', $pdf)], 'id = ? AND pdf_key IS NULL', [$reportVersionId])) storage()->delete($pdfKey);
  }
  $ids = db()->tx(function () use ($v, $reportVersionId) {
    $newest = db()->one('report_versions', 'report_id = ?', [$v['reportId']], ['id'], 'ORDER BY version DESC');
    // An older version finishing late must not go out.
    return $newest && $newest['id'] === $reportVersionId ? sendApproved($v['reportId'], null) : null;
  });
  if ($ids) flushMessages($ids);
}
