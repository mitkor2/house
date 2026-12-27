<?php
namespace HC\server\pages\reports;
use HC\AppError;
use function HC\domain\report\view\photosOf;
use function HC\domain\time\formatDate;
use function HC\obj;
use function HC\server\rate_limit\enforceIp;
use function HC\server\report\admin\reportDetail;
use function HC\server\report\links\{listShares, openReportLink};
use function HC\server\report\snapshot\loadDraft;
use function HC\server\storage\storage;

/** The addresses in the store stay on the server. */
function withoutKeys(mixed $v): mixed {
  if (!is_array($v)) return $v;
  unset($v['storageKey']);
  foreach ($v as $k => $x) $v[$k] = withoutKeys($x);
  return $v;
}
/** /admin/reports/[inspectionId]; admin only. */
function reportPage(string $inspectionId): ?array {
  $d = reportDetail($inspectionId);
  if (!$d) return null;
  $names = (array) $d['approver'];
  unset($d['approver']);
  if ($d['report']) $d['report']['versions'] = array_map(fn($v) => array_diff_key($v, ['pdfKey' => 1, 'approvedById' => 1]) + ['pdfReady' => $v['pdfKey'] !== null, 'approvedBy' => $names[$v['approvedById']] ?? null], $d['report']['versions']);
  return $d;
}
/** What the client would get if the report were approved now. The caller has checked requireViewer(). */
function draftPage(string $inspectionId): array {
  $draft = loadDraft($inspectionId);
  $urls = [];
  foreach (photosOf($draft) as $p) $urls[$p['id']] = storage()->signedUrl($p['storageKey'], 1800);
  return ['report' => withoutKeys($draft), 'urls' => obj($urls)];
}
/** /r/[token]; null when the visitor may not see a report. */
function clientReport(string $token): ?array {
  try { enforceIp('report-page', 60, 300); } catch (AppError) { return null; }
  $link = openReportLink($token);
  if (!$link) return null;
  // Only the client may see or make share links; a shared page does not even mention them.
  $day = fn($d) => $d ? formatDate($d) : null;
  return ['report' => withoutKeys($link['version']['snapshot']), 'shares' => $link['kind'] === 'client' ? array_map(fn($s) => ['id' => $s['id'], 'label' => $s['label'], 'created' => $day($s['createdAt']), 'opened' => $day($s['openedAt']), 'expires' => $day($s['expiresAt'])], listShares($link['reportId'])) : null];
}
