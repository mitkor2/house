<?php
namespace HC\server\config\recommendations;
use HC\V;
use function HC\{db, not_found};
use function HC\server\audit\audit;
use function HC\server\config\common\{changedFields, publicText};

function recommendationSchema(): V {
  $orNull = fn(string $s) => $s === '' ? null : $s;
  return V::obj([
    'matchKey' => V::str()->trim()->max(120)->map($orNull), 'title' => publicText(200, 2), 'text' => publicText(2000, 5), 'specialist' => publicText(120)->map($orNull),
    'due' => V::enum(['', 'before_signing', 'before_moving_in', 'within_month', 'at_renovation'])->map($orNull), 'active' => V::bool(),
  ]);
}
/** id = null creates. */
function saveRecommendation(string $actorId, ?string $id, mixed $raw): void {
  $data = V::parse(recommendationSchema(), $raw);
  db()->tx(function () use ($actorId, $id, $data) {
    if (!$id) { audit($actorId, 'recommendation.create', 'recommendation', db()->insert('recommendation_templates', $data)['id']); return; }
    $before = db()->get('recommendation_templates', $id) ?? throw not_found();
    db()->update('recommendation_templates', $data, 'id = ?', [$id]);
    audit($actorId, 'recommendation.update', 'recommendation', $id, ['fields' => changedFields($before, $data)]);
  });
}
/** Texts already used in findings are copies and stay. */
function deleteRecommendation(string $actorId, string $id): void {
  db()->tx(function () use ($actorId, $id) {
    if (!db()->delete('recommendation_templates', 'id = ?', [$id])) throw not_found();
    audit($actorId, 'recommendation.delete', 'recommendation', $id);
  });
}
