<?php
namespace HC\server\pages\findings;
use HC\AppError;
use function HC\db;
use function HC\server\findings\access\engineerEdits;
use function HC\server\findings\recalculateFindings;

/** Suggestions always match the answers the server has now. Idempotent, writes only what changed; nothing when the inspection was handed in meanwhile. */
function refreshFindings(array $user, string $inspectionId): void {
  try { db()->tx(function () use ($user, $inspectionId) { engineerEdits($user, $inspectionId); recalculateFindings($inspectionId); }); } catch (AppError $e) { if ($e->errorCode !== 'wrong_state') throw $e; }
}
