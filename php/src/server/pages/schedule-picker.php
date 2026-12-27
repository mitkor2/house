<?php
namespace HC\server\pages\schedule_picker;
use function HC\db;
use function HC\domain\time\{sofiaDay, sofiaToday};
use function HC\server\scheduling\appointments\{busySlots, visitDuration};
use function HC\server\settings\getSetting;

/** How far ahead a visit can be booked from the picker. */
const HORIZON_DAYS = 120;

/** What components/schedule-picker.tsx shows; null for an unknown request. Admin only. */
function pickerData(string $requestId): ?array {
  $r = db()->get('requests', $requestId, ['status', 'preferredSlots', 'asap', 'signingDeadline', 'clientId', 'packageId']);
  if (!$r) return null;
  $from = sofiaDay(sofiaToday())['start'];
  $to = $from->modify('+' . HORIZON_DAYS * 24 . ' hours');
  $package = db()->get('packages', $r['packageId'], ['name', 'durationMin']);
  return [
    'request' => array_diff_key($r, ['clientId' => 1, 'packageId' => 1]) + [
      'client' => db()->get('clients', $r['clientId'], ['email']), 'package' => $package, 'inspection' => db()->one('inspections', 'request_id = ?', [$requestId], ['startedAt']),
      'appointments' => array_map(fn($a) => array_diff_key($a, ['engineerId' => 1]) + ['engineer' => db()->get('users', $a['engineerId'], ['id', 'name'])],
        db()->select('appointments', 'request_id = ?', [$requestId], ['id', 'status', 'startsAt', 'endsAt', 'engineerId'], 'ORDER BY sequence DESC')),
    ],
    'engineers' => db()->select('users', "active = 1 AND EXISTS (SELECT 1 FROM roles x WHERE x.user_id = users.id AND x.role = 'engineer')", [], ['id', 'name'], 'ORDER BY name COLLATE utf8mb4_unicode_ci'),
    'busy' => busySlots($from, $to), 'workingHours' => getSetting('workingHours'), 'travelMin' => getSetting('travelMinutes'), 'durationMin' => visitDuration($package['durationMin'] ?? null),
    'from' => $from, 'to' => $to,
  ];
}
