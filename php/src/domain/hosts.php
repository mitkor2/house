<?php
namespace HC\domain\hosts;

/** Two addresses, one application: the site for clients, the app address for the team. Where a page belongs when opened on the wrong one, or null. */
function otherHost(?string $host, string $path, string $appUrl, ?string $siteUrl = null): ?string {
  if (!$siteUrl) return null;
  $h = fn(string $u) => ($x = parse_url($u))['host'] . (isset($x['port']) ? ":{$x['port']}" : '');
  $o = fn(string $u) => parse_url($u, PHP_URL_SCHEME) . '://' . $h($u);
  if ($h($appUrl) === $h($siteUrl)) return null;
  $staff = preg_match('#^/(admin|engineer|review|login|password|home)(/|$)#', $path) === 1;
  if ($host === 'www.' . $h($siteUrl)) return $o($staff ? $appUrl : $siteUrl) . $path;
  if ($host === $h($siteUrl) && $staff) return $o($appUrl) . $path;
  if ($host === $h($appUrl) && $path === '/') return $o($appUrl) . '/home';
  if ($host === $h($appUrl) && !$staff && !str_starts_with($path, '/dev/')) return $o($siteUrl) . $path;
  return null;
}
