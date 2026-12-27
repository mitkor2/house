<?php
namespace HC\server\report\links;
use function HC\{db, hash_token, js_trim, new_token, now, site_link};
use function HC\server\rate_limit\hit;
use function HC\server\settings\getSetting;

function linkExpiry(): \DateTimeImmutable { return now()->modify('+' . getSetting('reportLinkDays') * 86400 . ' seconds'); }

/** Mints a random token, stores only its hash, returns the absolute URL once. @param array $a {reportId, kind, label?} @return array{linkId:string,url:string} */
function createReportLink(array $a): array {
  $token = new_token();
  $link = db()->insert('report_links', ['reportId' => $a['reportId'], 'kind' => $a['kind'], 'label' => js_trim($a['label'] ?? '') ?: null, 'tokenHash' => hash_token($token), 'expiresAt' => linkExpiry()]);
  return ['linkId' => $link['id'], 'url' => site_link("/r/$token")];
}

/**
 * The version a client may open: the newest one with a stored PDF that existed when the report was last sent.
 * An approved but unsent correction stays invisible, and before the first sending there is nothing to show.
 * @return ?array{id:string,version:int,pdfKey:string,snapshot:array}
 */
function sentVersion(string $reportId): ?array {
  $sentAt = db()->get('reports', $reportId, ['sentAt'])['sentAt'] ?? null;
  return $sentAt ? db()->one('report_versions', 'report_id = ? AND pdf_key IS NOT NULL AND created_at <= ?', [$reportId, $sentAt], ['id', 'version', 'pdfKey', 'snapshot'], 'ORDER BY version DESC') : null;
}

/** Null for wrong, expired, revoked and not-yet-sent alike, so a visitor learns nothing. */
function openReportLink(string $token): ?array {
  if (!preg_match('/^[A-Za-z0-9_-]{43}$/D', $token)) return null;
  $link = db()->one('report_links', 'token_hash = ?', [hash_token($token)], ['id', 'reportId', 'kind', 'expiresAt', 'revokedAt', 'openedAt']);
  if (!$link || $link['revokedAt'] || ($link['expiresAt'] && $link['expiresAt'] <= now())) return null;
  // Pictures come through here too, so the window is wide.
  if (!hit('report-link', $link['id'], 600, 300)) return null;
  $version = sentVersion($link['reportId']);
  if (!$version) return null;
  if (!$link['openedAt']) db()->update('report_links', ['openedAt' => now()], 'id = ? AND opened_at IS NULL', [$link['id']]);
  return ['linkId' => $link['id'], 'reportId' => $link['reportId'], 'kind' => $link['kind'], 'expiresAt' => $link['expiresAt'], 'version' => $version];
}
/** Active share links; only for a visitor who holds a client link. */
function listShares(string $reportId): array {
  return db()->select('report_links', "report_id = ? AND kind = 'share' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)", [$reportId, now()], ['id', 'label', 'createdAt', 'openedAt', 'expiresAt'], 'ORDER BY created_at DESC, id');
}
