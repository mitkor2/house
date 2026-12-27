<?php
namespace HC\server\inspections\schema;
use HC\V;
use function HC\domain\checklist\schema\{answerValueSchema, contextSchema};
use const HC\domain\sync\MAX_SYNC_OPS;

function scope(): V { return V::union(V::literal('general'), V::uuid()); }
function questionKey(): V { return V::re('/^[a-z0-9_]{1,80}$/D'); }
function annotationsSchema(): V {
  $unit = V::num()->min(0)->max(1);
  return V::arr(V::obj(['type' => V::enum(['arrow', 'circle']), 'x1' => $unit, 'y1' => $unit, 'x2' => $unit, 'y2' => $unit]), 50);
}
function syncOpSchema(): V {
  static $s;
  if ($s) return $s;
  $name = V::str()->trim()->min(1)->max(80);
  $room = V::obj(['id' => V::uuid(), 'kind' => V::str()->max(40), 'name' => $name, 'sortOrder' => V::int()->min(0)->max(100_000)]);
  $op = fn(string $t, array $shape) => V::obj(['id' => V::uuid(), 'at' => V::datetime(), 't' => V::literal($t)] + $shape);
  return $s = V::tagged('t', [
    'setup' => $op('setup', ['context' => contextSchema(), 'rooms' => V::arr($room, 60), 'removedRoomIds' => V::arr(V::uuid(), 200)]),
    'room.add' => $op('room.add', ['room' => $room]),
    'room.rename' => $op('room.rename', ['roomId' => V::uuid(), 'name' => $name]),
    'room.remove' => $op('room.remove', ['roomId' => V::uuid()]),
    'answer' => $op('answer', [
      'scope' => scope(), 'questionKey' => questionKey(), 'value' => answerValueSchema()->nullable(), 'note' => V::str()->max(4000)->nullable(),
      'baseRev' => V::int()->min(0), 'prevOpId' => V::uuid()->nullable(), 'resolves' => V::bool()->opt(),
    ]),
    'finding.create' => $op('finding.create', [
      'scope' => scope(), 'questionKey' => questionKey()->nullable(), 'title' => V::str()->trim()->min(1)->max(300),
      'observed' => V::str()->max(4000), 'severity' => V::enum(['red', 'yellow']), 'photoIds' => V::arr(V::uuid(), 50),
    ]),
    'photo.update' => $op('photo.update', ['photoId' => V::uuid(), 'caption' => V::str()->max(500)->nullable()->opt(), 'annotations' => annotationsSchema()->opt()]),
    'photo.remove' => $op('photo.remove', ['photoId' => V::uuid()]),
  ]);
}
/** Operations are checked one by one, so a bad one does not hold back the rest. */
function syncRequestSchema(): V { return V::obj(['deviceId' => V::uuid(), 'ops' => V::arr(V::obj(['id' => V::uuid()], loose: true), MAX_SYNC_OPS, 1)]); }
function photoMetaSchema(): V {
  return V::obj([
    'id' => V::uuid(), 'scope' => scope(), 'questionKey' => questionKey()->nullable(), 'entryId' => V::str()->max(60)->nullable(), 'kind' => V::enum(['photo', 'plan']),
    'caption' => V::str()->max(500)->nullable(), 'annotations' => annotationsSchema(), 'takenAt' => V::datetime(),
  ]);
}
