<?php
namespace HC\server\jobs;
use function HC\{db, enqueue, now};
use function HC\domain\time\toSofia;

/**
 * The timetable, called by cron every few minutes: reminders every hour from minute 5, the nightly job from 3:20, Sofia time.
 * A missed minute is caught up at the next call. The mark in rate_limits stays after the job is gone, so each runs once per hour or day; nightly removes old marks.
 */
function scheduleDue(?\DateTimeImmutable $now = null): void {
  $now ??= now();
  $local = toSofia($now);
  if ((int) $local->format('i') >= 5) once('appointments.remind', $local->format('Y-m-d\TH P'), $now);
  if ($local->format('H:i') >= '03:20') once('maintenance.nightly', $local->format('Y-m-d'), $now);
}
function once(string $job, string $period, \DateTimeImmutable $now): void {
  db()->tx(function () use ($job, $period, $now) {
    if (db()->exec('INSERT IGNORE INTO rate_limits (`key`, count, window_ends_at) VALUES (?, 1, ?)', ["cron:$job:$period", $now->modify('+2 days')])) enqueue($job, [], null, "$job:$period");
  });
}
