<?php
namespace HC\server\inspections\visits;
use HC\AppError;
use function HC\{db, not_found};
use function HC\server\audit\audit;

function ownsInspection(string $userId, string $inspectionId): bool { return db()->count('inspections', 'id = ? AND engineer_id = ?', [$inspectionId, $userId]) > 0; }

const DONE = ['submitted', 'in_review', 'approved', 'sent', 'closed'];

/** Rows of $table by id, for a few parents at once. */
function byId(string $table, array $ids, array $fields): array { return array_column(db()->select($table, 'id IN (?)', [array_values(array_unique(array_filter($ids)))], ['id', ...$fields]), null, 'id'); }

/** Own visits only. No prices, no fee, no internal notes; client contact only while the visit is still ahead. @return array{open:array,done:array} */
function myVisits(string $userId): array {
  $place = ['city', 'district', 'address'];
  $visits = array_map(fn($a) => \HC\DB::typed('appointments', $a), db()->raw("SELECT a.starts_at, a.request_id FROM appointments a JOIN requests r ON r.id = a.request_id
    WHERE a.engineer_id = ? AND a.status = 'active' AND r.status IN ('scheduled', 'in_progress', 'returned') ORDER BY a.starts_at", [$userId]));
  $requests = byId('requests', array_column($visits, 'requestId'), ['number', 'status', 'clientId', 'propertyId', 'packageId']);
  $clients = byId('clients', array_column($requests, 'clientId'), ['name', 'phone']);
  $properties = byId('properties', array_column($requests, 'propertyId'), ['type', ...$place, 'floor', 'entranceBell', 'accessPerson', 'parkingNote']);
  $packages = byId('packages', array_column($requests, 'packageId'), ['name']);
  $inspections = array_column(db()->select('inspections', 'request_id IN (?)', [array_keys($requests)], ['requestId', 'id', 'engineerId', 'returnNote', 'submittedAt']), null, 'requestId');
  $without = fn(?array $row, string ...$keys) => $row ? array_diff_key($row, array_flip($keys)) : null;
  $open = array_map(function ($v) use ($requests, $clients, $properties, $packages, $inspections, $without) {
    $r = $requests[$v['requestId']];
    return ['startsAt' => $v['startsAt'], 'request' => [
      'id' => $r['id'], 'number' => $r['number'], 'status' => $r['status'], 'client' => $without($clients[$r['clientId']], 'id'), 'property' => $without($properties[$r['propertyId']], 'id'),
      'package' => $without($packages[$r['packageId'] ?? ''] ?? null, 'id'), 'inspection' => $without($inspections[$r['id']] ?? null, 'requestId'),
    ]];
  }, $visits);

  $handed = array_map(fn($i) => \HC\DB::typed('inspections', $i), db()->raw('SELECT i.id, i.submitted_at, i.request_id FROM inspections i JOIN requests r ON r.id = i.request_id
    WHERE i.engineer_id = ? AND r.status IN (?) ORDER BY i.submitted_at IS NULL DESC, i.submitted_at DESC LIMIT 20', [$userId, DONE]));
  $requests = byId('requests', array_column($handed, 'requestId'), ['number', 'status', 'propertyId']);
  $properties = byId('properties', array_column($requests, 'propertyId'), $place);
  $done = array_map(function ($i) use ($requests, $properties, $without) {
    $r = $requests[$i['requestId']];
    return ['id' => $i['id'], 'submittedAt' => $i['submittedAt'], 'request' => ['number' => $r['number'], 'status' => $r['status'], 'property' => $without($properties[$r['propertyId']], 'id')]];
  }, $handed);
  return ['open' => $open, 'done' => $done];
}

/** What the request says about the property; the engineer confirms it on site. Without a chosen package the main one applies. */
function defaultsFor(array $request): array {
  $p = db()->get('properties', $request['propertyId'], ['type', 'stage', 'construction', 'floor', 'hasGas', 'hasPlan']);
  // Booking asks for it, so this is only a request that was never booked.
  if (!$p['type']) throw new AppError(409, 'Видът на имота не е посочен. Обадете се в офиса.');
  return [
    'packageLevel' => db()->get('packages', $request['packageId'], ['level'])['level'] ?? 'detailed',
    'context' => [
      'propertyType' => $p['type'], 'stage' => $p['stage'] ?? 'old', 'construction' => $p['construction'] ?? 'unknown',
      'floor' => $p['floor'], 'above20m' => false, 'hasGas' => $p['hasGas'] ?? false, 'hasPlan' => $p['hasPlan'] ?? false,
    ],
  ];
}
/** The admin changed the request after the engineer had opened the visit ahead (D29). Nothing confirmed on site is touched. */
function refreshUnstarted(string $requestId): void {
  $open = db()->count('inspections', 'request_id = ? AND setup_confirmed_at IS NULL', [$requestId]);
  if ($open) db()->update('inspections', defaultsFor(db()->get('requests', $requestId, ['propertyId', 'packageId'])), 'request_id = ? AND setup_confirmed_at IS NULL', [$requestId]);
}

/**
 * Creates the inspection of a confirmed visit the first time its engineer opens it. Idempotent.
 * Status is not touched: opening it the evening before, to have it offline, is not a started visit.
 */
function openInspection(string $userId, string $requestId): string {
  return db()->tx(function () use ($userId, $requestId) {
    $r = db()->lock('requests', $requestId, ['status', 'propertyId', 'packageId']) ?? throw not_found();
    $mine = db()->count('appointments', "request_id = ? AND status = 'active' AND engineer_id = ?", [$requestId, $userId]) > 0;
    if ($i = db()->one('inspections', 'request_id = ?', [$requestId], ['id', 'engineerId', 'setupConfirmedAt'])) {
      if ($i['engineerId'] === $userId) return $i['id'];
      // The visit was given to another engineer before any work was done.
      if (!$mine || $r['status'] !== 'scheduled' || $i['setupConfirmedAt']) throw not_found();
      db()->update('inspections', ['engineerId' => $userId], 'id = ?', [$i['id']]);
      return $i['id'];
    }
    if (!$mine || $r['status'] !== 'scheduled') throw not_found();
    $version = db()->one('checklist_versions', 'published_at IS NOT NULL', [], ['id'], 'ORDER BY published_at DESC') ?? throw new AppError(409, 'Няма публикуван въпросник. Обадете се в офиса.');
    ['id' => $id] = db()->insert('inspections', ['requestId' => $requestId, 'engineerId' => $userId, 'checklistVersionId' => $version['id']] + defaultsFor($r));
    audit($userId, 'inspection.open', 'inspection', $id);
    return $id;
  });
}
