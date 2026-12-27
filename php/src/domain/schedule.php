<?php
namespace HC\domain\schedule;
use function HC\domain\time\{sofiaDay, sofiaToUtc, toSofia};

function minutes(string $hhmm): int { [$h, $m] = array_map(intval(...), explode(':', "$hhmm:0")); return $h * 60 + $m; }
/** morning < 12:00 <= noon < 15:00 <= afternoon (start of the visit, Sofia time). */
function dayPart(string $time): string { $m = minutes($time); return $m < 720 ? 'morning' : ($m < 900 ? 'noon' : 'afternoon'); }
function visitEnd(\DateTimeImmutable $startsAt, int $durationMin): \DateTimeImmutable { return $startsAt->modify("+$durationMin minutes"); }
/** Like sofiaToUtc, but null for an hour that the clock change skips. */
function visitStart(string $date, string $time): ?\DateTimeImmutable {
  $d = preg_match('/^\d{2}:\d{2}$/D', $time) ? sofiaToUtc($date, $time) : null;
  return $d && toSofia($d)->format('Y-m-d\TH:i') === "{$date}T$time" ? $d : null;
}
/** The visit itself must fit; travel afterwards may run past closing time. */
function isWithinWorkingHours(\DateTimeImmutable $startsAt, \DateTimeImmutable $endsAt, array $wh): bool {
  $s = toSofia($startsAt); $e = toSofia($endsAt);
  return $s->format('Y-m-d') === $e->format('Y-m-d') && in_array((int) $s->format('N'), $wh['days'], true)
    && minutes($s->format('H:i')) >= minutes($wh['from']) && minutes($e->format('H:i')) <= minutes($wh['to']);
}
/** Half-open spans that include travel time, exactly like the database trigger. */
function overlaps(array $a, array $b): bool { return $a['startsAt'] < $b['blockedUntil'] && $b['startsAt'] < $a['blockedUntil']; }
/** Every start inside working hours for one engineer and one Sofia day. Empty on a day off. */
function daySlots(array $a): array {
  if (!in_array((int) toSofia(sofiaDay($a['date'])['start'])->format('N'), $a['workingHours']['days'], true)) return [];
  $out = [];
  for ($m = minutes($a['workingHours']['from']); $m + $a['durationMin'] <= minutes($a['workingHours']['to']); $m += $a['stepMin'] ?? 30) {
    $time = sprintf('%02d:%02d', intdiv($m, 60), $m % 60);
    if (!$startsAt = visitStart($a['date'], $time)) continue;
    $span = ['startsAt' => $startsAt, 'blockedUntil' => visitEnd($startsAt, $a['durationMin'] + $a['travelMin'])];
    $busy = array_filter($a['busy'], fn($b) => overlaps($span, $b)) !== [];
    $out[] = ['time' => $time, 'startsAt' => $startsAt, 'part' => dayPart($time), 'state' => $startsAt <= $a['now'] ? 'past' : ($busy ? 'busy' : 'free')];
  }
  return $out;
}
