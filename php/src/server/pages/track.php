<?php
namespace HC\server\pages\track;
use HC\AppError;
use function HC\server\rate_limit\enforceIp;
use function HC\server\requests\track\trackRequest;
use function HC\server\settings\getSetting;

/** /z/[token]: too many tries from one address show a notice instead of the request. */
function trackPage(string $token): array {
  $limited = false;
  try { enforceIp('track-ip', 120, 600); } catch (AppError) { $limited = true; }
  return ['phone' => getSetting('contactPhone'), 'limited' => $limited, 'view' => $limited ? null : trackRequest($token)];
}
