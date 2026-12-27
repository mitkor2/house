<?php
namespace HC\server\inspections\load;
use function HC\{db, not_found};

/** The pinned version of the questionnaire. */
function checklistOf(string $checklistVersionId): array { return db()->get('checklist_versions', $checklistVersionId, ['content'])['content']; }
function liveRooms(string $inspectionId): array { return db()->select('inspection_rooms', 'inspection_id = ? AND deleted_at IS NULL', [$inspectionId], ['id', 'kind', 'name', 'sortOrder'], 'ORDER BY sort_order'); }

/**
 * Answers, rooms and the pinned checklist version, ready for visibleScopes() and suggestFindings().
 * A cleared answer stays in the table as JSON null (its revision and note are still needed) and is left out here.
 */
function loadInspectionInput(string $inspectionId): array {
  $i = db()->get('inspections', $inspectionId, ['context', 'packageLevel', 'checklistVersionId']) ?? throw not_found();
  return [
    'checklist' => checklistOf($i['checklistVersionId']), 'context' => $i['context'], 'packageLevel' => $i['packageLevel'], 'rooms' => liveRooms($inspectionId),
    'answers' => array_values(array_filter(db()->select('answers', 'inspection_id = ?', [$inspectionId], ['scope', 'questionKey', 'value', 'note']), fn($a) => $a['value'] !== null)),
  ];
}
