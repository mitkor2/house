<?php
namespace HC\domain\time;
use function HC\now;

const ZONE = 'Europe/Sofia';
function zone(): \DateTimeZone { static $z; return $z ??= new \DateTimeZone(ZONE); }
function toSofia(\DateTimeInterface $d): \DateTimeImmutable { return \DateTimeImmutable::createFromInterface($d)->setTimezone(zone()); }
/** 12.03.2026 */
function formatDate(\DateTimeInterface $d): string { return toSofia($d)->format('d.m.Y'); }
/** 14:30 */
function formatTime(\DateTimeInterface $d): string { return toSofia($d)->format('H:i'); }
function formatDateTime(\DateTimeInterface $d): string { return toSofia($d)->format('d.m.Y, H:i'); }
/** Local Sofia date + time -> UTC. Null for impossible input. An hour skipped by the clock change moves forward, like luxon. */
function sofiaToUtc(string $date, string $time): ?\DateTimeImmutable {
  if (!preg_match('/^(\d{4})-(\d\d)-(\d\d)$/D', $date, $d) || !checkdate((int) $d[2], (int) $d[3], (int) $d[1])) return null;
  if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/D', $time)) return null;
  return (new \DateTimeImmutable("$date $time", zone()))->setTimezone(\HC\utc());
}
/** UTC bounds of a Sofia calendar day (YYYY-MM-DD); DST-safe. @return array{start:\DateTimeImmutable,end:\DateTimeImmutable} */
function sofiaDay(string $date): array {
  $d = new \DateTimeImmutable("$date 00:00", zone());
  return ['start' => $d->setTimezone(\HC\utc()), 'end' => $d->modify('+1 day')->setTimezone(\HC\utc())];
}
function sofiaToday(?\DateTimeInterface $now = null): string { return toSofia($now ?? now())->format('Y-m-d'); }
