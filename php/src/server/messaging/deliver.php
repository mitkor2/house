<?php
namespace HC\server\messaging\deliver;
use function HC\{db, log_line, now, site_link, track_token};
use function HC\server\messaging\ics\buildIcs;
use function HC\server\messaging\layout\emailHtml;
use function HC\server\messaging\notify\visitAddress;
use function HC\server\messaging\providers\{mailFrom, sendMail, sendSms};
use function HC\server\report\links\createReportLink;
use HC\server\messaging\providers\SendFailed;
use const HC\server\messaging\templates\LINK_MARK;

/** The message no longer makes sense (moved visit, withdrawn report). Final: retrying cannot help. */
final class Obsolete extends \RuntimeException {}

/**
 * Job 'message.send'. The row stays locked while sending, so parallel or repeated jobs send once, and a link minted for
 * a failed attempt is rolled back. Throws on a provider failure so the queue retries.
 */
function deliverMessage(string $messageId): void {
  try {
    // Sending is the last step but one: after it only the row this transaction already holds is written, so a deadlock cannot repeat it.
    db()->tx(function () use ($messageId) {
      $m = db()->select('message_log', 'id = ?', [$messageId], '*', 'FOR UPDATE SKIP LOCKED')[0] ?? null;
      if (!$m || $m['status'] === 'sent') return;
      [$link, $ics] = context($m);
      $text = $link ? str_replace(LINK_MARK, $link, $m['body']) : $m['body'];
      $subject = $m['subject'] ?? 'House Check';
      if ($m['channel'] === 'sms') sendSms(['to' => $m['recipient'], 'text' => $text]);
      else sendMail(['to' => $m['recipient'], 'subject' => $subject, 'text' => $text, 'html' => emailHtml($subject, $text), 'ics' => $ics]);
      db()->update('message_log', ['status' => 'sent', 'sentAt' => now(), 'error' => null], 'id = ?', [$m['id']]);
    });
  } catch (\Throwable $e) {
    $before = db()->get('message_log', $messageId, ['error'])['error'] ?? '';
    $attempt = (preg_match('/^опит (\d+)/u', $before ?? '', $n) ? (int) $n[1] : 0) + 1;
    // Other texts may quote the address, so only the kind of error is kept.
    $reason = $e instanceof Obsolete || $e instanceof SendFailed ? $e->getMessage() : ($e instanceof \PDOException ? 'SQL ' . ($e->errorInfo[1] ?? '') : (new \ReflectionClass($e))->getShortName());
    db()->update('message_log', ['status' => 'failed', 'error' => "опит $attempt: " . mb_substr($reason, 0, 60)], "id = ? AND status <> 'sent'", [$messageId]);
    if (!$e instanceof Obsolete) throw $e;
    log_line('info', 'message skipped as obsolete', ['messageId' => $messageId]);
  }
}

/** What is built only at the moment of sending: the secret link and the calendar file. @return array{0:?string,1:?array} */
function context(array $m): array {
  [$type, $entityId] = explode(':', $m['dedupeKey'] ?? '') + ['', ''];
  if (!$type || !$entityId || !$m['recipient']) throw new Obsolete('данните са изтрити');
  if ($type === 'report.ready') return [reportLink($entityId, $m['recipient']), null];
  $link = $m['requestId'] && str_starts_with($m['template'], 'client.') ? site_link('/z/' . track_token($m['requestId'])) : null;
  return [$link, str_starts_with($type, 'appointment.') ? visitFile($type, $entityId, $m) : null];
}
function reportLink(string $reportVersionId, string $recipient): string {
  $v = db()->raw('SELECT v.version, v.report_id, (SELECT MAX(n.version) FROM report_versions n WHERE n.report_id = v.report_id) AS latest, q.status, c.email
    FROM report_versions v JOIN reports r ON r.id = v.report_id JOIN inspections i ON i.id = r.inspection_id JOIN requests q ON q.id = i.request_id JOIN clients c ON c.id = q.client_id WHERE v.id = ?', [$reportVersionId])[0] ?? null;
  if (!$v || !in_array($v['status'], ['approved', 'sent', 'closed'], true)) throw new Obsolete('докладът не е одобрен');
  if ((int) $v['latest'] !== (int) $v['version']) throw new Obsolete('има по-нова версия');
  if ($v['email'] !== $recipient) throw new Obsolete('имейлът на клиента е сменен');
  return createReportLink(['reportId' => $v['report_id'], 'kind' => 'client'])['url'];
}
function visitFile(string $type, string $appointmentId, array $m): ?array {
  $a = db()->get('appointments', $appointmentId, ['requestId', 'startsAt', 'endsAt', 'status', 'sequence', 'engineerId']) ?? throw new Obsolete('часът вече не съществува');
  $cancel = str_contains($m['template'], 'appointment_cancelled');
  if (!$cancel && $a['status'] !== 'active') throw new Obsolete('часът вече е променен');
  if ($type === 'appointment.reminder' && $a['startsAt'] <= now()) throw new Obsolete('огледът е минал');
  if ($m['channel'] !== 'email' || $type === 'appointment.reminder') return null;
  $r = db()->raw('SELECT q.number, p.address, p.district, p.city FROM requests q JOIN properties p ON p.id = q.property_id WHERE q.id = ?', [$a['requestId']])[0];
  $method = $cancel ? 'CANCEL' : 'REQUEST';
  return ['method' => $method, 'content' => buildIcs([
    'method' => $method, 'uid' => $a['requestId'],
    // A replaced visit is withdrawn with the number its successor already uses.
    'sequence' => $a['status'] === 'moved' ? $a['sequence'] + 1 : $a['sequence'],
    'startsAt' => $a['startsAt'], 'endsAt' => $a['endsAt'], 'stamp' => now(), 'attendee' => $m['recipient'],
    'organizer' => ['name' => 'House Check', 'email' => mailFrom()[0]],
    'summary' => "Оглед на жилище {$r['number']}", 'location' => visitAddress($r),
    'description' => str_starts_with($m['template'], 'client.') ? 'Инженер: ' . db()->get('users', $a['engineerId'], ['name'])['name'] : 'Оглед на House Check',
  ])];
}
