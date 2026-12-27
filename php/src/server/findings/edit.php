<?php
namespace HC\server\findings\edit;
use HC\{AppError, Invalid, V};
use function HC\{db, js_trim, not_found};
use function HC\server\audit\audit;
use function HC\server\findings\access\{engineerEdits, reviewerEdits};
use function HC\server\findings\{createManualFinding, linkPhotos, photosOfFindings, recalculateFindings};
use function HC\server\inspections\photos\switchPlan;
use const HC\domain\findings\FORBIDDEN_WORDS;
use const HC\domain\rules\LOCKED_RED_RULES;

const WORDS = 'Не използваме думите „сертифициран“, „гарантираме“ и „патентован“.';
/** Text a client will read. */
function clientText(int $max, string $empty = 'Полето е задължително.'): V {
  return V::str()->trim()->min(1, $empty)->max($max, "Най-много $max знака.")->refine(fn($s) => !preg_match(FORBIDDEN_WORDS, $s), WORDS);
}
function orNull(int $max, string $message = V::DEFAULT): V { return V::str()->max($max, $message)->nullable()->map(fn($s) => js_trim($s ?? '') === '' ? null : js_trim($s)); }
function optional(int $max): V { return orNull($max, "Най-много $max знака.")->refine(fn($s) => $s === null || !preg_match(FORBIDDEN_WORDS, $s), WORDS); }
function due(): V { return V::enum(['before_signing', 'before_moving_in', 'within_month', 'at_renovation'])->nullable(); }
function photoIds(): V { return V::arr(V::uuid(), 50); }
function findingPatch(): V {
  return V::obj(array_map(fn(V $s) => $s->opt(), [
    'title' => clientText(200), 'observed' => clientText(4000), 'recommendation' => optional(2000), 'specialist' => optional(200), 'due' => due(), 'severity' => V::enum(['red', 'yellow', 'info']),
    // Why the level differs; internal.
    'severityReason' => V::str()->trim()->max(1000), 'noPhotoReason' => orNull(1000), 'photoIds' => photoIds(),
  ]));
}

function access(array $user, string $role, string $inspectionId): array { return $role === 'engineer' ? engineerEdits($user, $inspectionId) : reviewerEdits($user, $inspectionId); }
function findingOf(string $inspectionId, string $id): array { return db()->one('findings', 'id = ? AND inspection_id = ?', [$id, $inspectionId]) ?? throw not_found(); }

/** @param string $role 'engineer' or 'reviewer' */
function updateFinding(array $user, string $role, string $inspectionId, string $findingId, mixed $raw): void {
  $patch = V::parse(findingPatch(), $raw);
  $text = array_diff_key($patch, ['severity' => 1, 'severityReason' => 1, 'photoIds' => 1]);
  db()->tx(function () use ($user, $role, $inspectionId, $findingId, $patch, $text) {
    access($user, $role, $inspectionId);
    $f = findingOf($inspectionId, $findingId);
    if (!$f['active']) throw new AppError(409, 'Констатацията вече не е активна. Презаредете страницата.', 'inactive');
    $data = array_filter($text, fn($v, $k) => $f[$k] !== $v, ARRAY_FILTER_USE_BOTH);
    $changed = array_keys($data);
    $edited = [...$f['editedFields'], ...$changed];
    $severity = $patch['severity'] ?? null;
    if ($severity && $severity !== $f['severity']) {
      if (in_array($f['ruleKey'], LOCKED_RED_RULES, true) && $severity !== 'red') throw new Invalid(['severity' => 'Парапет под нормата остава червен.']);
      $reason = $patch['severityReason'] ?? '';
      $undo = $role === 'engineer' && $severity === $f['suggestedSeverity'];
      if (!$undo && $reason === '') throw new Invalid(['severityReason' => 'Напишете защо сменяте нивото.']);
      $data += ['severity' => $severity, 'severityReason' => $undo ? null : $reason];
      $changed[] = 'severity';
      $edited = $undo ? array_diff($edited, ['severity']) : [...$edited, 'severity'];
    }
    if (isset($patch['photoIds'])) {
      $ids = array_values(array_unique($patch['photoIds']));
      if ($ids !== (photosOfFindings([$findingId])[$findingId] ?? [])) {
        // Links to photos deleted on the device are kept out of the check; new ones must belong to this inspection.
        if (db()->count('photos', "id IN (?) AND inspection_id = ? AND kind = 'photo' AND deleted_at IS NULL", [$ids, $inspectionId]) !== count($ids)) throw not_found();
        db()->delete('finding_photos', 'finding_id = ?', [$findingId]);
        linkPhotos($findingId, $ids);
        $changed[] = $edited[] = 'photos';
      }
    }
    if (!$changed) return;
    db()->update('findings', $data + ['editedFields' => array_values(array_unique($edited))], 'id = ?', [$f['id']]);
    audit($user['id'], 'finding.edit', 'finding', $f['id'], ['fields' => $changed] + (isset($data['severity']) ? ['from' => $f['severity'], 'to' => $severity] : []));
  });
}

function dismissFinding(array $user, string $inspectionId, string $findingId, mixed $rawReason): void {
  ['reason' => $reason] = V::parse(V::obj(['reason' => V::str()->trim()->min(3, 'Напишете причина.')->max(1000)]), ['reason' => $rawReason]);
  db()->tx(function () use ($user, $inspectionId, $findingId, $reason) {
    engineerEdits($user, $inspectionId);
    $f = findingOf($inspectionId, $findingId);
    if (in_array($f['ruleKey'], LOCKED_RED_RULES, true)) throw new AppError(409, 'Парапет под нормата не се отхвърля. Ако мярката е грешна, поправете я във въпросника.', 'locked');
    db()->update('findings', ['active' => false, 'dismissedReason' => $reason], 'id = ?', [$f['id']]);
    audit($user['id'], 'finding.dismiss', 'finding', $f['id']);
  });
}
function restoreFinding(array $user, string $inspectionId, string $findingId): void {
  db()->tx(function () use ($user, $inspectionId, $findingId) {
    engineerEdits($user, $inspectionId);
    $f = findingOf($inspectionId, $findingId);
    db()->update('findings', ['dismissedReason' => null], 'id = ?', [$f['id']]);
    // Comes back only if its answer still holds.
    recalculateFindings($inspectionId);
    audit($user['id'], 'finding.restore', 'finding', $f['id']);
  });
}

function manualFinding(): V {
  return V::obj([
    'id' => V::uuid(), 'scope' => V::union(V::literal('general'), V::uuid()), 'title' => clientText(200), 'observed' => clientText(4000), 'severity' => V::enum(['red', 'yellow']),
    'recommendation' => optional(2000)->def(null), 'specialist' => optional(200)->def(null), 'due' => due()->def(null), 'photoIds' => photoIds()->def([]),
  ]);
}
function addManualFinding(array $user, string $inspectionId, mixed $raw): void {
  $f = V::parse(manualFinding(), $raw);
  db()->tx(function () use ($user, $inspectionId, $f) {
    engineerEdits($user, $inspectionId);
    $repeated = db()->count('findings', 'id = ?', [$f['id']]) > 0;
    createManualFinding($f + ['inspectionId' => $inspectionId, 'questionKey' => null]);
    if ($repeated) return;
    db()->update('findings', array_intersect_key($f, ['recommendation' => 1, 'specialist' => 1, 'due' => 1]), 'id = ?', [$f['id']]);
    audit($user['id'], 'finding.create', 'finding', $f['id']);
  });
}

/** Point {x, y} on the plan the engineer uploaded; null removes it. */
function placeOnPlan(array $user, string $inspectionId, string $findingId, mixed $planPhotoId, mixed $rawPoint): void {
  $unit = V::num()->min(0)->max(1);
  $point = V::parse(V::obj(['x' => $unit, 'y' => $unit])->nullable(), $rawPoint);
  db()->tx(function () use ($user, $inspectionId, $findingId, $planPhotoId, $point) {
    $i = engineerEdits($user, $inspectionId);
    $f = findingOf($inspectionId, $findingId);
    $plan = db()->one('photos', "id = ? AND inspection_id = ? AND kind = 'plan' AND deleted_at IS NULL", [V::parse(V::uuid(), $planPhotoId), $inspectionId], ['id']) ?? throw not_found();
    if ($i['planPhotoId'] !== $plan['id']) switchPlan($inspectionId, $plan['id']);
    db()->update('findings', ['planX' => $point['x'] ?? null, 'planY' => $point['y'] ?? null], 'id = ?', [$f['id']]);
  });
}
