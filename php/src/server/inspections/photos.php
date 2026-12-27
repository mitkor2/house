<?php
namespace HC\server\inspections\photos;
use HC\{AppError, V};
use function HC\{db, not_found, now, uuid};
use function HC\server\audit\audit;
use function HC\server\inspections\access\{assertEditable, assertTarget, holds, lockStatus, requireOwnInspection, requireViewer};
use function HC\server\inspections\load\checklistOf;
use function HC\server\inspections\pictures\{drawOn, sniff, uprightJpeg};
use function HC\server\inspections\schema\photoMetaSchema;
use function HC\server\storage\storage;
use const HC\server\inspections\pictures\{JPEG_QUALITY, REPORT_EDGE};

function folder(string $inspectionId, string $photoId): string { return "inspections/$inspectionId/photos/$photoId"; }

/** Points belong to one drawing; another drawing starts empty. */
function switchPlan(string $inspectionId, ?string $planPhotoId): void {
  db()->update('findings', ['planX' => null, 'planY' => null], 'inspection_id = ? AND plan_x IS NOT NULL', [$inspectionId]);
  db()->update('inspections', ['planPhotoId' => $planPhotoId], 'id = ?', [$inspectionId]);
}

/** Idempotent by the device-made photo id. @return array{id:string} */
function uploadPhoto(string $inspectionId, array $user, mixed $meta, string $data): array {
  ['id' => $inspectionId, 'requestId' => $requestId] = requireOwnInspection($inspectionId, $user);
  $m = V::parse(photoMetaSchema(), $meta);
  $sha = hash('sha256', $data);
  $known = function () use ($m, $inspectionId, $sha): bool {
    $p = db()->get('photos', $m['id'], ['inspectionId', 'sha256']);
    if ($p && ($p['inspectionId'] !== $inspectionId || $p['sha256'] !== $sha)) throw new AppError(422, 'Снимката не е приета: номерът ѝ вече е зает.', 'invalid');
    return $p !== null;
  };
  if ($known()) return ['id' => $m['id']];
  assertEditable(db()->get('requests', $requestId, ['status'])['status']);
  assertTarget(checklistOf(db()->get('inspections', $inspectionId, ['checklistVersionId'])['checklistVersionId']), $inspectionId, $m['scope'], $m['questionKey']);

  ['jpeg' => $report, 'width' => $width, 'height' => $height] = uprightJpeg($data, REPORT_EDGE, JPEG_QUALITY);
  $type = sniff($data);
  $dir = folder($inspectionId, $m['id']);
  $originalKey = "$dir/original." . ($type === 'jpeg' ? 'jpg' : $type);
  $reportKey = "$dir/report.jpg";
  $annotatedKey = $m['annotations'] ? "$dir/annotated-" . substr($sha, 0, 12) . '.jpg' : null;
  storage()->put($originalKey, $data, "image/$type");
  storage()->put($reportKey, $report, 'image/jpeg');
  if ($annotatedKey) storage()->put($annotatedKey, drawOn($report, $m['annotations']), 'image/jpeg');
  try {
    db()->tx(function () use ($m, $inspectionId, $requestId, $user, $originalKey, $reportKey, $annotatedKey, $width, $height, $data, $sha) {
      assertEditable(lockStatus($requestId));
      if (!holds($inspectionId, $user['id'])) throw not_found();
      db()->insert('photos', [
        'takenAt' => min($m['takenAt'], now()), 'inspectionId' => $inspectionId, 'originalKey' => $originalKey, 'reportKey' => $reportKey, 'annotatedKey' => $annotatedKey,
        'width' => $width, 'height' => $height, 'sizeBytes' => strlen($data), 'sha256' => $sha,
      ] + $m);
      if ($m['kind'] === 'plan') switchPlan($inspectionId, $m['id']);
    });
  } catch (\PDOException $e) {
    // The same photo arrived twice at once: the files are identical, the first row stands.
    if (($e->errorInfo[1] ?? 0) !== 1062 || !$known()) throw $e;
  }
  return ['id' => $m['id']];
}

/** Draws the marks on the clean copy and returns its key. false = no such photo here yet; null = marks removed. */
function renderAnnotated(string $inspectionId, string $photoId, array $annotations): string|null|false {
  $p = db()->one('photos', 'id = ? AND inspection_id = ?', [$photoId, $inspectionId], ['reportKey']);
  if (!$p) return false;
  if (!$annotations) return null;
  // Always a new file: an approved report may already print the earlier copy.
  $key = folder($inspectionId, $photoId) . '/annotated-' . uuid() . '.jpg';
  storage()->put($key, drawOn(storage()->get($p['reportKey']), $annotations), 'image/jpeg');
  return $key;
}
/** @param array $edit {caption?, annotations?, annotatedKey?} */
function savePhotoEdit(string $inspectionId, string $photoId, array $edit): bool {
  // Marks without a drawn copy: the photo row appeared after rendering was attempted. Try again as a whole.
  if (isset($edit['annotations']) && !array_key_exists('annotatedKey', $edit)) return false;
  return $edit === [] ? db()->count('photos', 'id = ? AND inspection_id = ?', [$photoId, $inspectionId]) > 0 : db()->update('photos', $edit, 'id = ? AND inspection_id = ?', [$photoId, $inspectionId]) > 0;
}
/** Soft: files and row stay. False when there is nothing to remove. */
function removePhoto(string $inspectionId, string $photoId): bool {
  if (!db()->update('photos', ['deletedAt' => now()], 'id = ? AND inspection_id = ? AND deleted_at IS NULL', [$photoId, $inspectionId])) return false;
  if (db()->get('inspections', $inspectionId, ['planPhotoId'])['planPhotoId'] === $photoId) {
    $previous = db()->one('photos', "inspection_id = ? AND kind = 'plan' AND deleted_at IS NULL", [$inspectionId], ['id'], 'ORDER BY created_at DESC');
    switchPlan($inspectionId, $previous['id'] ?? null);
  }
  return true;
}

/** Short-lived link. $variant: view = with the marks when there are any; report = clean copy without marks; original. */
function photoUrl(string $inspectionId, string $photoId, array $user, string $variant): string {
  requireViewer($inspectionId, $user);
  $p = db()->one('photos', 'id = ? AND inspection_id = ? AND deleted_at IS NULL', [strtolower($photoId), strtolower($inspectionId)], ['originalKey', 'reportKey', 'annotatedKey']) ?? throw not_found();
  if ($variant === 'original') {
    audit($user['id'], 'photo.original', 'photo', strtolower($photoId));
    return storage()->signedUrl($p['originalKey']);
  }
  return storage()->signedUrl($variant === 'report' ? $p['reportKey'] : $p['annotatedKey'] ?? $p['reportKey']);
}
