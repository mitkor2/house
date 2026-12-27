<?php
namespace HC\server\report\share;
use HC\AppError;
use function HC\{db, not_found, now};
use function HC\server\audit\audit;
use function HC\server\rate_limit\enforce;
use function HC\server\report\links\{createReportLink, openReportLink};

const MAX_SHARES = 20;
/** Holding a client link is the only right to share; a share link gets the same answer as a wrong one. */
function clientLink(string $token): array {
  $link = openReportLink($token);
  return $link && $link['kind'] === 'client' ? $link : throw not_found();
}
/** @return array{linkId:string,url:string} */
function createShare(string $token, string $label): array {
  $own = clientLink($token);
  enforce('report-share', $own['reportId'], 20, 3600);
  return db()->tx(function () use ($own, $label) {
    db()->lock('reports', $own['reportId'], ['id']);
    if (db()->count('report_links', "report_id = ? AND kind = 'share' AND revoked_at IS NULL", [$own['reportId']]) >= MAX_SHARES) throw new AppError(409, 'Имате твърде много активни линкове. Спрете някой от тях.', 'too_many');
    $made = createReportLink(['reportId' => $own['reportId'], 'kind' => 'share', 'label' => $label]);
    // A shared link never outlives the link it was made from.
    if ($own['expiresAt']) db()->update('report_links', ['expiresAt' => $own['expiresAt']], 'id = ? AND expires_at > ?', [$made['linkId'], $own['expiresAt']]);
    audit(null, 'report.share', 'report_link', $made['linkId']);
    return $made;
  });
}
function revokeShare(string $token, string $linkId): void {
  $own = clientLink($token);
  if (!db()->update('report_links', ['revokedAt' => now()], "id = ? AND report_id = ? AND kind = 'share' AND revoked_at IS NULL", [$linkId, $own['reportId']])) throw not_found();
  audit(null, 'report.share_revoked', 'report_link', $linkId);
}
