<?php
// php bin/cron.php, every 5 minutes from the hosting's cron: puts due reminders and the nightly job in the queue, then does the waiting work.
namespace HC;
require __DIR__ . '/../src/bootstrap.php';
if (PHP_SAPI !== 'cli') exit;
set_time_limit(0);
// Two crons never work at once: the lock belongs to the connection and goes with it, also after a crash.
$lock = 'hc-cron:' . substr(sha1(cfg()['db_dsn']), 0, 16);
if (!(int) db()->raw('SELECT GET_LOCK(?, 0) AS ok', [$lock])[0]['ok']) exit;
try {
  server\jobs\scheduleDue();
  run_jobs(240);
} catch (\Throwable $e) {
  log_error('cron failed', $e);
  exit(1);
} finally {
  db()->raw('SELECT RELEASE_LOCK(?)', [$lock]);
}
