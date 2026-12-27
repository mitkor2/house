<?php
namespace HC\server\inspections\submit;
use HC\AppError;
use function HC\{db, js_trim, now};
use function HC\domain\checklist\completeness\missing;
use function HC\domain\time\toSofia;
use function HC\server\findings\access\{afterCommit, engineerEdits};
use function HC\server\findings\recalculateFindings;
use function HC\server\inspections\load\loadInspectionInput;
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\workflow\transition\transition;

/** Required questions without an answer. They reach the report as „не е проверено“, never as fine. */
function missingAnswers(string $inspectionId): array {
  $groups = db()->raw("SELECT scope, question_key, COUNT(*) AS n FROM photos WHERE inspection_id = ? AND deleted_at IS NULL AND kind = 'photo' GROUP BY scope, question_key", [$inspectionId]);
  $counts = [];
  foreach ($groups as $g) $counts["{$g['scope']}|{$g['question_key']}"] = (int) $g['n'];
  return missing(loadInspectionInput($inspectionId), $counts);
}
function missingKey(array $m): string { return "{$m['scope']}|{$m['questionKey']}"; }

/** Active findings of the given levels that fail $bad: 'no_photo' or 'no_recommendation'. */
function findingsWhere(string $inspectionId, array $levels, string $bad): array {
  $list = db()->select('findings', 'inspection_id = ? AND active AND severity IN (?)', [$inspectionId, $levels], ['id', 'title', 'recommendation', 'noPhotoReason'], 'ORDER BY sort_order, id');
  $withPhoto = array_column(db()->raw('SELECT DISTINCT f.id FROM findings f JOIN finding_photos x ON x.finding_id = f.id JOIN photos p ON p.id = x.photo_id AND p.deleted_at IS NULL WHERE f.inspection_id = ?', [$inspectionId]), 'id');
  return array_values(array_filter($list, fn($f) => $bad === 'no_photo' ? !in_array($f['id'], $withPhoto, true) && js_trim($f['noPhotoReason'] ?? '') === '' : js_trim($f['recommendation'] ?? '') === ''));
}
function quoteTitles(array $list): string { return implode(', ', array_map(fn($f) => "„{$f['title']}“", $list)); }

/** End of the next calendar day in Sofia: „докладът е готов на следващия ден“. */
function reportDueAt(\DateTimeInterface $visit): \DateTimeImmutable { return toSofia($visit)->modify('+1 day')->setTime(23, 59, 59)->setTimezone(\HC\utc()); }

/** $a['confirmedMissing'] are the unanswered questions the engineer saw and accepted; any other one stops the submission. */
function submitInspection(array $user, string $inspectionId, array $a): void {
  $messages = db()->tx(function () use ($user, $inspectionId, $a) {
    $i = engineerEdits($user, $inspectionId);
    if (!$i['setupConfirmedAt']) throw new AppError(409, 'Първо потвърдете настройката на огледа.', 'setup_required');
    recalculateFindings($inspectionId);
    $open = count(array_filter(missingAnswers($inspectionId), fn($m) => !in_array(missingKey($m), $a['confirmedMissing'], true)));
    if ($open) throw new AppError(409, "Има въпроси без отговор ($open). Отговорете или потвърдете, че остават непроверени.", 'missing_answers');
    if ($noPhoto = findingsWhere($inspectionId, ['red'], 'no_photo')) throw new AppError(409, 'Червена констатация без снимка: ' . quoteTitles($noPhoto) . '. Добавете снимка или напишете причина.', 'red_without_photo');
    db()->update('inspections', ['submittedAt' => now(), 'summaryConfirmedAt' => null, 'returnNote' => null], 'id = ?', [$inspectionId]);
    // Counted from the visit, not from a late submission (D35). A second submission after a return keeps the first deadline.
    if (!db()->one('reports', 'inspection_id = ?', [$inspectionId], ['id']))
      db()->insert('reports', ['inspectionId' => $inspectionId, 'number' => $i['request']['number'], 'dueAt' => reportDueAt($i['startedAt'] ?? now())]);
    transition($i['requestId'], 'submitted', $user);
    return notify(['type' => 'inspection.submitted', 'inspectionId' => $inspectionId]);
  });
  afterCommit(fn() => flushMessages($messages));
}
