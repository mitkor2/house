<?php
namespace HC\server\findings;
use HC\AppError;
use function HC\{db, not_found};
use function HC\domain\checklist\visibility\visibleScopes;
use function HC\domain\rules\suggestFindings;
use function HC\server\inspections\load\loadInspectionInput;
use const HC\domain\rules\LOCKED_RED_RULES;

/** Every write to findings, submission and review takes this lock first, then the request row. */
function lockInspection(string $inspectionId): void { db()->lock('inspections', $inspectionId, ['id']) ?? throw not_found(); }

/** Photo ids by finding, in order. @return array<string,string[]> */
function photosOfFindings(array $findingIds): array {
  $out = [];
  foreach (db()->select('finding_photos', 'finding_id IN (?)', [$findingIds], ['findingId', 'photoId'], 'ORDER BY sort_order, photo_id') as $p) $out[$p['findingId']][] = $p['photoId'];
  return $out;
}
/** createMany with skipDuplicates. */
function linkPhotos(string $findingId, array $photoIds, int $from = 0): void {
  foreach (array_values($photoIds) as $n => $id) db()->exec('INSERT INTO finding_photos (finding_id, photo_id, sort_order) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE photo_id = photo_id', [$findingId, $id, $from + $n]);
}

/** Upserts suggestions by dedupeKey; keeps fields people edited; deactivates stale ones. Idempotent. */
function recalculateFindings(string $inspectionId): void {
  db()->tx(function () use ($inspectionId) {
    lockInspection($inspectionId);
    $input = loadInspectionInput($inspectionId);
    $byKey = array_column(db()->select('findings', 'inspection_id = ?', [$inspectionId]), null, 'dedupeKey');
    $linked = photosOfFindings(array_column($byKey, 'id'));
    $photos = db()->select('photos', "inspection_id = ? AND deleted_at IS NULL AND kind = 'photo'", [$inspectionId], ['id', 'scope', 'questionKey', 'entryId'], 'ORDER BY taken_at');
    $templates = [];
    foreach (db()->select('recommendation_templates', 'active AND match_key IS NOT NULL', [], ['matchKey', 'text', 'specialist', 'due'], 'ORDER BY title COLLATE utf8mb4_unicode_ci, id') as $t) $templates[$t['matchKey']] ??= $t;
    $attach = function (string $id, array $edited, array $photos) use ($linked) {
      $have = $linked[$id] ?? [];
      if (!in_array('photos', $edited, true)) linkPhotos($id, array_diff(array_column($photos, 'id'), $have), count($have));
    };

    foreach (suggestFindings($input) as $sortOrder => $s) {
      $old = $byKey[$s['dedupeKey']] ?? null;
      unset($byKey[$s['dedupeKey']]);
      $edited = $old['editedFields'] ?? [];
      $locked = in_array($s['ruleKey'], LOCKED_RED_RULES, true);
      $severity = $old && in_array('severity', $edited, true) && !$locked ? $old['severity'] : $s['severity'];
      // Rule first, then the field of a repeater row („window.works“), then the question.
      $t = $severity === 'red' || $severity === 'yellow' ? $templates[$s['ruleKey'] ?? ''] ?? $templates[explode('|', $s['dedupeKey'])[1]] ?? $templates[$s['questionKey']] ?? null : null;
      $auto = [
        'title' => $s['title'], 'observed' => $s['observed'], 'severity' => $severity, 'recommendation' => $t['text'] ?? $old['recommendation'] ?? null,
        'specialist' => $t ? $t['specialist'] : ($old['specialist'] ?? null), 'due' => $t ? $t['due'] : ($old['due'] ?? null),
      ];
      $always = ['measurement' => $s['measurement'], 'suggestedSeverity' => $s['severity'], 'sortOrder' => $sortOrder];
      if (!$old) {
        $id = db()->insert('findings', $auto + $always + [
          'inspectionId' => $inspectionId, 'dedupeKey' => $s['dedupeKey'], 'scope' => $s['scope'], 'questionKey' => $s['questionKey'], 'ruleKey' => $s['ruleKey'], 'entryId' => $s['entryId'], 'source' => $s['source'], 'editedFields' => [],
        ])['id'];
      } else {
        $id = $old['id'];
        $data = array_filter($auto, fn($k) => $k === 'severity' || !in_array($k, $edited, true), ARRAY_FILTER_USE_KEY) + $always + ['active' => ($old['dismissedReason'] ?? '') === ''];
        if (array_filter($data, fn($v, $k) => $old[$k] !== $v, ARRAY_FILTER_USE_BOTH)) db()->update('findings', $data, 'id = ?', [$id]);
      }
      $attach($id, $edited, array_filter($photos, fn($p) => $p['scope'] === $s['scope'] && $p['questionKey'] === $s['questionKey'] && (!$s['entryId'] || $p['entryId'] === $s['entryId'])));
    }

    // What is left was not suggested this time.
    $scopes = array_column(visibleScopes($input), 'scope');
    foreach ($byKey as $f) {
      $manual = $f['source'] === 'manual' || $f['source'] === 'note';
      // A person's own finding lives as long as its room does.
      $active = $manual && in_array($f['scope'], $scopes, true) && ($f['dismissedReason'] ?? '') === '';
      if ($f['active'] !== $active) db()->update('findings', ['active' => $active], 'id = ?', [$f['id']]);
      // A photo taken for a manual finding may arrive after it; the device marks it with entryId = finding id.
      if ($manual) $attach($f['id'], $f['editedFields'], array_filter($photos, fn($p) => $p['entryId'] === $f['id']));
    }
  });
}

/**
 * Called by the sync API and the findings screen. `id` comes from the device: repeating the call changes nothing,
 * except that photos which had not arrived the first time are linked.
 * @param array $f {id, inspectionId, scope, questionKey, title, observed, severity, photoIds}
 */
function createManualFinding(array $f): void {
  db()->tx(function () use ($f) {
    lockInspection($f['inspectionId']);
    $existing = db()->get('findings', $f['id'], ['inspectionId', 'editedFields']);
    if ($existing && $existing['inspectionId'] !== $f['inspectionId']) throw not_found();
    if (!$existing) {
      if ($f['scope'] !== 'general' && !db()->count('inspection_rooms', 'id = ? AND inspection_id = ? AND deleted_at IS NULL', [$f['scope'], $f['inspectionId']]))
        throw new AppError(422, 'Помещението не е намерено.', 'unknown_scope');
      db()->insert('findings', [
        'id' => $f['id'], 'inspectionId' => $f['inspectionId'], 'dedupeKey' => "manual:{$f['id']}", 'scope' => $f['scope'], 'questionKey' => $f['questionKey'], 'source' => 'manual',
        'title' => $f['title'], 'observed' => $f['observed'], 'severity' => $f['severity'], 'suggestedSeverity' => $f['severity'], 'sortOrder' => 10_000, 'editedFields' => [],
      ]);
    }
    if (in_array('photos', $existing['editedFields'] ?? [], true) || !$f['photoIds']) return;
    $known = array_column(db()->select('photos', "id IN (?) AND inspection_id = ? AND kind = 'photo'", [$f['photoIds'], $f['inspectionId']], ['id']), 'id');
    linkPhotos($f['id'], array_intersect($f['photoIds'], $known));
  });
}
