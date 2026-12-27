<?php
namespace HC\server\scheduling\remind;
use function HC\{db, enqueue, log_error, now};
use function HC\domain\time\{sofiaDay, toSofia};
use function HC\server\messaging\notify\{flushMessages, notify};

/** Nobody gets a text message at night: reminders leave between 9:00 and 21:00 Sofia time. */
const FROM_HOUR = 9;
const TO_HOUR = 21;

/** Hourly job: reminders for tomorrow's visits (Sofia calendar), exactly once; re-enqueues work whose job was lost. */
function remindTomorrow(?\DateTimeImmutable $now = null): void {
  $now ??= now();
  $local = toSofia($now);
  $failed = 0;
  if ((int) $local->format('G') >= FROM_HOUR && (int) $local->format('G') < TO_HOUR) {
    ['start' => $start, 'end' => $end] = sofiaDay($local->modify('+1 day')->format('Y-m-d'));
    $due = db()->raw("SELECT a.id FROM appointments a JOIN requests q ON q.id = a.request_id WHERE a.status = 'active' AND a.reminder_sent_at IS NULL AND a.starts_at >= ? AND a.starts_at < ? AND q.status = 'scheduled'", [$start, $end]);
    foreach ($due as ['id' => $id]) {
      try {
        flushMessages(db()->tx(function () use ($id, $now) {
          // The conditional update is the claim: a parallel run waits here and then finds nothing.
          $n = db()->update('appointments', ['reminderSentAt' => $now], "id = ? AND status = 'active' AND reminder_sent_at IS NULL", [$id]);
          return $n ? notify(['type' => 'appointment.reminder', 'appointmentId' => $id]) : [];
        }));
      } catch (\Throwable $e) {
        $failed++;
        log_error('reminder failed', $e, ['appointmentId' => $id]);
      }
    }
  }
  $stale = $now->modify('-10 minutes');
  flushMessages(array_column(db()->select('message_log', "status = 'queued' AND created_at < ?", [$stale], ['id'], 'ORDER BY created_at LIMIT 500'), 'id'));
  foreach (db()->select('report_versions', 'pdf_key IS NULL AND created_at < ?', [$stale], ['id'], 'LIMIT 100') as ['id' => $id]) enqueue('report.pdf', ['reportVersionId' => $id], null, $id);
  if ($failed) throw new \RuntimeException('some reminders failed');
}
