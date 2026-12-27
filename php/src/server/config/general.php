<?php
namespace HC\server\config\general;
use function HC\db;
use function HC\server\audit\audit;
use function HC\server\config\common\changedFields;
use function HC\server\settings\{getSetting, setSetting};

/** Saves only what differs and records which settings changed, never their values. */
function saveSettings(string $actorId, array $values): void {
  db()->tx(function () use ($actorId, $values) {
    $before = [];
    foreach (array_keys($values) as $k) $before[$k] = getSetting($k);
    foreach (changedFields($before, $values) as $k) {
      setSetting($k, $values[$k]);
      audit($actorId, 'setting.update', 'setting', $k);
    }
  });
}
