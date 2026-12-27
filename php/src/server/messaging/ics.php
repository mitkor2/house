<?php
namespace HC\server\messaging\ics;

/** RFC 5545 / 5546. Pure. */
function utc(\DateTimeInterface $d): string { return \DateTimeImmutable::createFromInterface($d)->setTimezone(\HC\utc())->format('Ymd\THis\Z'); }
function esc(string $s): string { return str_replace(["\r\n", "\r", "\n"], '\n', str_replace(['\\', ';', ','], ['\\\\', '\;', '\,'], $s)); }
function param(string $s): string { return '"' . strtr($s, "\"\r\n", '   ') . '"'; }
function mailto(string $s): string { return 'mailto:' . preg_replace('/[\s\p{Z};,]/u', '', $s); }
/** Lines are at most 75 octets; a UTF-8 character is never split. */
function fold(string $line): string {
  $out = []; $cur = '';
  foreach (mb_str_split($line) as $ch) {
    if (strlen($cur) + strlen($ch) > 75) { $out[] = $cur; $cur = ' '; }
    $cur .= $ch;
  }
  return implode("\r\n", [...$out, $cur]);
}
/** @param array $e {method: REQUEST|CANCEL, uid, sequence, startsAt, endsAt, stamp, summary, location, description, organizer: {name, email}, attendee} */
function buildIcs(array $e): string {
  return implode("\r\n", array_map(fold(...), [
    'BEGIN:VCALENDAR', 'PRODID:-//House Check//Platform//BG', 'VERSION:2.0', 'CALSCALE:GREGORIAN', "METHOD:{$e['method']}",
    'BEGIN:VEVENT', "UID:{$e['uid']}", "SEQUENCE:{$e['sequence']}", 'DTSTAMP:' . utc($e['stamp']), 'DTSTART:' . utc($e['startsAt']), 'DTEND:' . utc($e['endsAt']),
    'SUMMARY:' . esc($e['summary']), 'LOCATION:' . esc($e['location']), 'DESCRIPTION:' . esc($e['description']),
    'ORGANIZER;CN=' . param($e['organizer']['name']) . ':' . mailto($e['organizer']['email']),
    'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:' . mailto($e['attendee']),
    'STATUS:' . ($e['method'] === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'), 'TRANSP:OPAQUE',
    'END:VEVENT', 'END:VCALENDAR',
  ])) . "\r\n";
}
