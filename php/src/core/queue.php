<?php
namespace HC;

/**
 * Work that must not hold up the browser. Jobs hold ids only. They run right after the answer was sent (finish_request),
 * and cron picks up the rest every few minutes: retries, reminders, anything a crash left behind.
 * message.send {messageId}, report.pdf {reportVersionId}, appointments.remind, maintenance.nightly
 */
const MAX_ATTEMPTS = 6;
/** Call after the transaction commits. */
function enqueue(string $name, array $data = [], ?\DateTimeInterface $startAfter = null, ?string $singletonKey = null): void {
  if (cfg()['test']) { Effects::$list[] = ['enqueue', [$name, obj($data), obj(array_filter(['startAfter' => $startAfter, 'singletonKey' => $singletonKey]))]]; }
  // A job that waits is not queued twice; one that was given up starts over.
  db()->exec('INSERT INTO jobs (name, data, singleton_key, run_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE
    run_at = IF(failed_at IS NULL, run_at, VALUES(run_at)), attempts = IF(failed_at IS NULL, attempts, 0), failed_at = NULL', [$name, json_enc(obj($data)), $singletonKey, $startAfter ?? now()]);
}
/** Seen only by the test bridge. */
final class Effects { public static array $list = []; }

function job_handlers(): array {
  return [
    'message.send' => fn(array $d) => server\messaging\deliver\deliverMessage($d['messageId']),
    'report.pdf' => fn(array $d) => server\report\pdf_job\renderReportPdf($d['reportVersionId']),
    'appointments.remind' => fn() => server\scheduling\remind\remindTomorrow(),
    'maintenance.nightly' => fn() => server\maintenance\nightly(),
  ];
}
/** Runs due jobs one after another until none is left or the time is up. Several processes may run this at once. */
function run_jobs(int $seconds = 50): int {
  $until = microtime(true) + $seconds;
  for ($done = 0; microtime(true) < $until; $done++) {
    $job = db()->tx(function () {
      $j = db()->raw('SELECT id, name, data, attempts FROM jobs WHERE failed_at IS NULL AND run_at <= ? AND (locked_until IS NULL OR locked_until < ?) ORDER BY run_at, id LIMIT 1 FOR UPDATE SKIP LOCKED', [now(), now()])[0] ?? null;
      // Attempts are counted before the work, so a job that kills the process every time ends as well.
      if ($j && $j['attempts'] >= MAX_ATTEMPTS) { db()->exec('UPDATE jobs SET failed_at = ? WHERE id = ?', [now(), $j['id']]); return ['name' => null] + $j; }
      if ($j) db()->exec('UPDATE jobs SET locked_until = ?, attempts = attempts + 1 WHERE id = ?', [now()->modify('+15 minutes'), $j['id']]);
      return $j;
    });
    if (!$job) break;
    if (!$job['name']) { log_error('job given up', new \RuntimeException('no result'), ['id' => $job['id']]); continue; }
    try {
      job_handlers()[$job['name']](arr(json_dec($job['data'])));
      db()->exec('DELETE FROM jobs WHERE id = ?', [$job['id']]);
    } catch (\Throwable $e) {
      log_error('job failed', $e, ['job' => $job['name'], 'id' => $job['id']]);
      $n = $job['attempts'] + 1;
      db()->exec('UPDATE jobs SET locked_until = NULL, run_at = ?, failed_at = ? WHERE id = ?', [now()->modify('+' . 20 * 2 ** $n . ' seconds'), $n >= MAX_ATTEMPTS ? now() : null, $job['id']]);
    }
  }
  return $done;
}
