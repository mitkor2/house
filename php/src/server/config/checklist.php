<?php
namespace HC\server\config\checklist;
use HC\{AppError, V};
use HC\domain\checklist\edit\EditError;
use function HC\{db, js_trim, locked, not_found, now};
use function HC\domain\checklist\edit\{applyPatch, diffChecklists, patchSchema};
use function HC\domain\checklist\schema\parseChecklist;
use function HC\server\audit\audit;

function currentChecklist(): ?array { return db()->one('checklist_versions', 'published_at IS NOT NULL', [], '*', 'ORDER BY version DESC'); }

/** One draft at a time. Opens the existing one, else copies the published version. */
function openDraft(string $actorId): string {
  return locked('hc.checklist', fn() => db()->tx(function () use ($actorId) {
    $draft = db()->one('checklist_versions', 'published_at IS NULL', [], ['id']);
    if ($draft) return $draft['id'];
    $base = currentChecklist() ?? throw new AppError(409, 'Няма публикуван въпросник.');
    $id = db()->insert('checklist_versions', ['label' => $base['label'], 'content' => $base['content'], 'createdById' => $actorId])['id'];
    audit($actorId, 'checklist.draft_create', 'checklist_version', $id, ['from' => $base['id']]);
    return $id;
  }));
}
/** The row lock makes parallel edits apply one after another instead of overwriting each other. */
function lockDraft(string $id): array {
  $row = db()->lock('checklist_versions', $id) ?? throw not_found();
  if ($row['publishedAt']) throw new AppError(409, 'Публикувана версия не се променя. Направете нова чернова.', 'published');
  return $row;
}
function editDraft(string $actorId, string $id, mixed $raw): void {
  $patch = V::parse(patchSchema(), $raw);
  db()->tx(function () use ($actorId, $id, $patch) {
    $row = lockDraft($id);
    try { $r = applyPatch(parseChecklist($row['content']), $patch); } catch (EditError $e) { throw new AppError(422, $e->getMessage(), 'invalid'); }
    if (!$r['changed']) return;
    db()->update('checklist_versions', ['content' => $r['checklist']], 'id = ?', [$id]);
    audit($actorId, "checklist.{$patch['op']}", 'checklist_version', $id, ['target' => $r['target'], 'fields' => $r['changed']]);
  });
}
/** Inspections already started keep the version they began with. */
function publishDraft(string $actorId, string $id, string $label): void {
  $name = mb_substr(js_trim($label), 0, 120);
  if (mb_strlen($name) < 2) throw new AppError(422, 'Напишете име на версията.', 'invalid');
  locked('hc.checklist', fn() => db()->tx(function () use ($actorId, $id, $name) {
    $row = lockDraft($id);
    $next = parseChecklist($row['content']);
    $base = currentChecklist();
    if ($base && !diffChecklists(parseChecklist($base['content']), $next)) throw new AppError(409, 'Черновата е същата като публикуваната версия.', 'no_changes');
    db()->update('checklist_versions', ['label' => $name, 'publishedAt' => now()], 'id = ?', [$id]);
    audit($actorId, 'checklist.publish', 'checklist_version', $id, ['version' => $row['version']]);
  }));
}
function discardDraft(string $actorId, string $id): void {
  db()->tx(function () use ($actorId, $id) {
    lockDraft($id);
    db()->delete('checklist_versions', 'id = ?', [$id]);
    audit($actorId, 'checklist.draft_discard', 'checklist_version', $id);
  });
}
