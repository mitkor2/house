<?php
namespace HC\server\findings\view;
use function HC\{db, js_trim, not_found};
use function HC\domain\checklist\visibility\visibleScopes;
use function HC\domain\findings\{formatAnswer, sortFindings};
use function HC\server\findings\photosOfFindings;
use function HC\server\inspections\load\loadInspectionInput;
use function HC\server\storage\storage;
use const HC\domain\rules\LOCKED_RED_RULES;
use HC\domain\checklist\visibility\AnswerIndex;

/** Long enough to work through the page; the links are signed and private. */
const TTL_SEC = 2 * 3600;

/** Findings, answers and photos for staff screens (InspectionView in src/server/findings/view.ts). No client name, phone, price or fee is selected. */
function loadInspectionView(string $inspectionId): array {
  $i = db()->get('inspections', $inspectionId, ['id', 'requestId', 'engineerId', 'reviewerId', 'setupConfirmedAt', 'submittedAt', 'summary', 'summaryConfirmedAt', 'returnNote', 'planPhotoId']) ?? throw not_found();
  $request = db()->get('requests', $i['requestId'], ['number', 'status', 'propertyId']);
  $report = db()->one('reports', 'inspection_id = ?', [$inspectionId], ['id', 'dueAt']);
  $input = loadInspectionInput($inspectionId);
  $planPhotoId = $i['planPhotoId'];
  $inspection = array_diff_key($i, ['requestId' => 1, 'planPhotoId' => 1]) + [
    'engineer' => db()->get('users', $i['engineerId'], ['name']), 'reviewer' => db()->get('users', $i['reviewerId'], ['name']),
    'report' => $report ? ['dueAt' => $report['dueAt'], 'versions' => db()->select('report_versions', 'report_id = ?', [$report['id']], ['version'], 'ORDER BY version DESC LIMIT 1')] : null,
  ];

  $photos = $plans = [];
  foreach (db()->select('photos', 'inspection_id = ? AND deleted_at IS NULL', [$inspectionId], ['id', 'scope', 'questionKey', 'kind', 'reportKey', 'annotatedKey', 'annotations', 'caption', 'width', 'height'], 'ORDER BY taken_at') as $p) {
    $view = [
      'id' => $p['id'], 'url' => storage()->signedUrl($p['annotatedKey'] ?? $p['reportKey'], TTL_SEC), 'scope' => $p['scope'], 'questionKey' => $p['questionKey'], 'caption' => $p['caption'],
      // Marks are drawn over the photo only until a marked copy exists.
      'annotations' => $p['annotatedKey'] !== null ? [] : $p['annotations'], 'width' => $p['width'], 'height' => $p['height'],
    ];
    if ($p['kind'] === 'plan') $plans[$p['id']] = $view; else $photos[] = $view;
  }
  $plan = $plans[$planPhotoId ?? ''] ?? (end($plans) ?: null);
  $live = array_column($photos, 'id');

  $index = new AnswerIndex($input['answers']);
  $visible = visibleScopes($input);
  $answers = [];
  $scopes = array_map(fn($s) => ['scope' => $s['scope'], 'title' => $s['title'], 'groups' => array_map(fn($g) => ['key' => $g['key'], 'title' => $g['title'], 'items' => array_map(function ($q) use ($s, $index, $photos, $input, &$answers) {
    $a = $index->get($s['scope'], $q['key']);
    $photoIds = array_values(array_column(array_filter($photos, fn($p) => $p['scope'] === $s['scope'] && $p['questionKey'] === $q['key']), 'id'));
    $n = count($photoIds);
    $viaPhotos = $q['type'] === 'photos' && !$a && $n > 0;
    $note = js_trim($a['note'] ?? '');
    return $answers["{$s['scope']}|{$q['key']}"] = [
      'key' => $q['key'], 'label' => $q['label'], 'answer' => $viaPhotos ? ($n === 1 ? '1 снимка' : "$n снимки") : formatAnswer($q, $a['value'] ?? null, $input['rooms']), 'answered' => $a !== null || $viaPhotos,
      'notChecked' => ($a['value']['t'] ?? null) === 'not_checked', 'note' => $note === '' ? null : $note, 'internal' => ($q['internal'] ?? null) === true, 'photoIds' => $photoIds,
    ];
  }, $g['items'])], $s['groups'])], $visible);
  $rules = array_column($input['checklist']['rules'], null, 'key');
  $titles = array_column($visible, 'title', 'scope');
  $rows = db()->select('findings', 'inspection_id = ?', [$inspectionId]);
  $linked = photosOfFindings(array_column($rows, 'id'));
  $number = 0;
  $findings = array_map(function ($f) use ($answers, $rules, $titles, $linked, $live, $plan, $planPhotoId, &$number) {
    $a = $answers["{$f['scope']}|{$f['questionKey']}"] ?? null;
    $rule = $rules[$f['ruleKey'] ?? ''] ?? null;
    return array_intersect_key($f, array_flip(['id', 'scope', 'title', 'observed', 'measurement', 'recommendation', 'specialist', 'due', 'severity', 'suggestedSeverity', 'severityReason', 'active', 'dismissedReason', 'noPhotoReason'])) + [
      // 1..n over red and yellow, as in the report; null for notes and inactive ones.
      'number' => $f['active'] && in_array($f['severity'], ['red', 'yellow'], true) ? ++$number : null,
      'room' => $titles[$f['scope']] ?? 'Премахнато помещение',
      // The level cannot be lowered (DECISIONS D15).
      'locked' => in_array($f['ruleKey'], LOCKED_RED_RULES, true), 'manual' => $f['source'] === 'manual' || $f['source'] === 'note',
      // The rule rests on a norm nobody has confirmed yet.
      'unconfirmedNorm' => !empty($rule['norm']) && empty($rule['confirmed']),
      // note is INTERNAL
      'question' => $a['label'] ?? null, 'answer' => $a['answer'] ?? null, 'note' => $a['note'] ?? null,
      'photoIds' => array_values(array_intersect($linked[$f['id']] ?? [], $live)),
      'plan' => $plan && $plan['id'] === $planPhotoId && $f['planX'] !== null && $f['planY'] !== null ? ['x' => $f['planX'], 'y' => $f['planY']] : null,
    ];
  }, sortFindings($rows));
  return $inspection + [
    'number' => $request['number'], 'status' => $request['status'], 'property' => db()->get('properties', $request['propertyId'], ['type', 'city', 'district', 'address', 'areaDm2', 'floor']),
    'stage' => $input['context']['stage'], 'packageLevel' => $input['packageLevel'], 'findings' => $findings, 'scopes' => $scopes, 'photos' => $photos, 'plan' => $plan,
  ];
}
/** For the list of ready recommendations. */
function loadTemplates(): array { return db()->select('recommendation_templates', 'active', [], ['id', 'title', 'text', 'specialist', 'due'], 'ORDER BY title COLLATE utf8mb4_unicode_ci, id'); }
