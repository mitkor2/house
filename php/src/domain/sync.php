<?php
namespace HC\domain\sync;
use function HC\arr;

/** Wire format between the device and /api/inspections/[id]: src/domain/sync.ts. */
const EDITABLE = ['in_progress', 'returned'];
/** scheduled: opened ahead of the visit. Only the setup operation is accepted, and it starts the visit. */
const ACCEPTS_SETUP = ['scheduled', ...EDITABLE];
function lockedMessage(string $status): string {
  $why = match ($status) {
    'cancelled' => 'Заявката е отказана.',
    'new', 'calling', 'no_answer' => 'Часът на огледа е отменен и се уговаря нов.',
    default => 'Огледът вече е предаден.',
  };
  return "$why Промените са запазени само на това устройство.";
}
const MAX_SYNC_BODY = 2_000_000;
const MAX_SYNC_OPS = 100;
const MAX_PHOTO_BYTES = 15_000_000;

/** The question as asked in this scope of the pinned checklist, or null. $roomKind null = 'general'. */
function findQuestion(array $checklist, ?string $roomKind, string $key): ?array {
  $blocks = arr($checklist['blocks']);
  $items = $roomKind === null ? array_merge(...array_column($checklist['general'], 'items')) : array_merge(...array_map(fn($b) => $blocks[$b]['items'] ?? [], arr($checklist['rooms'])[$roomKind]['blocks'] ?? []));
  foreach ($items as $i) if ($i['key'] === $key) return $i['type'] !== 'auto' ? $i : null;
  return null;
}
