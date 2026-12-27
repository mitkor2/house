<?php
namespace HC\server\inspections\measurements;
use function HC\{arr, db, js_trim};

/** Keeps `measurements` equal to the entries of the „reading“ answer (block "measure" in checklist.json) in this scope. */
function projectMeasurements(string $inspectionId, string $scope, string $questionKey, ?array $value): void {
  if ($questionKey !== 'reading') return;
  db()->delete('measurements', 'inspection_id = ? AND scope = ?', [$inspectionId, $scope]);
  if (($value['t'] ?? null) !== 'repeater') return;
  $text = fn(?array $v) => in_array($v['t'] ?? null, ['text', 'choice'], true) && js_trim($v['v']) !== '' ? js_trim($v['v']) : null;
  foreach (array_column($value['entries'], null, 'id') as $e) {
    $f = arr($e['fields']);
    db()->insert('measurements', [
      'inspectionId' => $inspectionId, 'scope' => $scope, 'entryId' => $e['id'],
      'device' => $text($f['device'] ?? null), 'place' => $text($f['place'] ?? null), 'value' => $text($f['value'] ?? null), 'unit' => $text($f['unit'] ?? null),
      'problem' => ($f['problem']['t'] ?? null) === 'yesno' && $f['problem']['v'], 'photoId' => ($f['photo']['t'] ?? null) === 'photo' ? $f['photo']['photoId'] : null,
    ]);
  }
}
