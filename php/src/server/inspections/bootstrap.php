<?php
namespace HC\server\inspections\bootstrap;
use function HC\{db, iso};
use function HC\server\inspections\access\requireOwnInspection;
use function HC\server\inspections\load\{checklistOf, liveRooms};

/** Everything the engineer's device needs to work without a connection. */
function bootstrapInspection(string $inspectionId, array $user): array {
  ['id' => $id, 'requestId' => $requestId] = requireOwnInspection($inspectionId, $user);
  $i = db()->get('inspections', $id, ['id', 'packageLevel', 'context', 'setupConfirmedAt', 'returnNote', 'checklistVersionId']);
  $r = db()->get('requests', $requestId, ['number', 'status', 'propertyId']);
  $p = db()->get('properties', $r['propertyId'], ['city', 'district', 'address']);
  return [
    'userId' => $user['id'], 'id' => $id, 'requestNumber' => $r['number'], 'status' => $r['status'], 'returnNote' => $i['returnNote'], 'address' => implode(', ', array_filter($p)),
    'packageLevel' => $i['packageLevel'], 'checklist' => checklistOf($i['checklistVersionId']), 'context' => $i['context'], 'setupConfirmed' => $i['setupConfirmedAt'] !== null, 'rooms' => liveRooms($id),
    'answers' => array_map(fn($a) => ['answeredAt' => iso($a['answeredAt'])] + $a, db()->select('answers', 'inspection_id = ?', [$id], ['scope', 'questionKey', 'value', 'note', 'rev', 'answeredAt'])),
    'photos' => db()->select('photos', 'inspection_id = ? AND deleted_at IS NULL', [$id], ['id', 'scope', 'questionKey', 'entryId', 'kind', 'caption', 'annotations'], 'ORDER BY taken_at'),
  ];
}
