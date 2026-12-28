<?php
namespace HC\server\report\snapshot;
use function HC\{db, not_found, now, utc};
use function HC\domain\report\build\buildReport;
use function HC\domain\time\toSofia;
use function HC\server\inspections\load\loadInspectionInput;
use function HC\server\settings\getSetting;

/** The report is due by the end of the next Sofia day after the visit. */
function reportDueAt(\DateTimeInterface $visit): \DateTimeImmutable { return toSofia($visit)->modify('+1 day')->setTime(23, 59, 59, 999000)->setTimezone(utc()); }

/**
 * Loads exactly the columns a client may see; no fees, partner, contacts or internal notes are ever selected.
 * @param array $meta {version, versionReason, issuedAt, reviewerName?}
 */
function loadReportSnapshot(string $inspectionId, array $meta): array {
  $i = db()->get('inspections', $inspectionId, ['requestId', 'engineerId', 'reviewerId', 'packageLevel', 'summary', 'planPhotoId', 'textOverrides', 'startedAt', 'submittedAt', 'createdAt']) ?? throw not_found();
  $r = db()->get('requests', $i['requestId'], ['number', 'propertyId']);
  $nameOf = fn(?string $id) => db()->get('users', $id, ['name'])['name'] ?? '';
  $photosOf = [];
  foreach (db()->raw('SELECT fp.finding_id, fp.photo_id FROM finding_photos fp JOIN findings f ON f.id = fp.finding_id WHERE f.inspection_id = ? ORDER BY fp.sort_order, fp.photo_id', [$inspectionId]) as $p) $photosOf[$p['finding_id']][] = $p['photo_id'];
  $findings = db()->select('findings', 'inspection_id = ?', [$inspectionId],
    ['id', 'dedupeKey', 'scope', 'questionKey', 'ruleKey', 'entryId', 'title', 'observed', 'measurement', 'recommendation', 'specialist', 'due', 'severity', 'sortOrder', 'active', 'planX', 'planY'], 'ORDER BY dedupe_key');
  $photos = db()->select('photos', 'inspection_id = ? AND deleted_at IS NULL', [$inspectionId], ['id', 'scope', 'questionKey', 'entryId', 'reportKey', 'annotatedKey', 'caption', 'width', 'height'], 'ORDER BY taken_at IS NULL, taken_at, id');
  return buildReport([
    'number' => db()->one('reports', 'inspection_id = ?', [$inspectionId], ['number'])['number'] ?? $r['number'], 'version' => $meta['version'], 'versionReason' => $meta['versionReason'], 'issuedAt' => $meta['issuedAt'],
    'inspectedAt' => $i['startedAt'] ?? db()->one('appointments', "request_id = ? AND status = 'active'", [$i['requestId']], ['startsAt'])['startsAt'] ?? $i['submittedAt'] ?? $i['createdAt'],
    'input' => loadInspectionInput($inspectionId), 'packageName' => db()->one('packages', 'level = ?', [$i['packageLevel']], ['name'])['name'] ?? '',
    'property' => db()->get('properties', $r['propertyId'], ['areaDm2', 'city', 'district', 'address']),
    'engineerName' => $nameOf($i['engineerId']), 'reviewerName' => $meta['reviewerName'] ?? $nameOf($i['reviewerId']),
    'company' => getSetting('company'), 'scopeText' => getSetting('reportScopeText'),
    'summary' => $i['summary'], 'textOverrides' => $i['textOverrides'], 'planPhotoId' => $i['planPhotoId'],
    'findings' => array_map(fn($f) => ['photoIds' => $photosOf[$f['id']] ?? []] + $f, $findings),
    'photos' => array_map(fn($p) => ['storageKey' => $p['annotatedKey'] ?? $p['reportKey']] + $p, $photos),
  ]);
}
/** What the report would look like if it were approved now. Nobody has approved it, so that name stays empty. */
function loadDraft(string $inspectionId): array {
  $last = db()->raw('SELECT MAX(v.version) AS n FROM report_versions v JOIN reports r ON r.id = v.report_id WHERE r.inspection_id = ?', [$inspectionId])[0]['n'];
  return loadReportSnapshot($inspectionId, ['version' => (int) $last + 1, 'versionReason' => null, 'issuedAt' => now(), 'reviewerName' => '']);
}
