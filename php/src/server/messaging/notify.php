<?php
namespace HC\server\messaging\notify;
use function HC\{arr, date_utc, db, enqueue, js_trim, log_error, ms, now, staff_link, uuid};
use function HC\domain\phone\formatPhone;
use function HC\domain\time\{formatDate, formatTime};
use function HC\domain\units\formatArea;
use function HC\server\messaging\templates\fill;
use function HC\server\settings\getSetting;
use const HC\domain\labels\{ACCESS_LABEL, PROPERTY_LABEL};
use const HC\server\messaging\templates\{LINK_MARK, TEMPLATES};

/** Explicit columns: no price, fee, discount or internal note is ever loaded here. */
function requestInfo(string $id): array {
  $r = db()->get('requests', $id, ['id', 'number', 'accessBy', 'callTime', 'clientNote', 'clientId', 'propertyId']) ?? throw new \RuntimeException('request is gone');
  return $r + [
    'client' => db()->get('clients', $r['clientId'], ['name', 'email', 'phone', 'anonymizedAt']),
    'property' => db()->get('properties', $r['propertyId'], ['type', 'city', 'district', 'address', 'areaDm2', 'entranceBell', 'accessPerson', 'parkingNote']),
  ];
}
function join(?string ...$parts): string { return implode(', ', array_filter(array_map(fn($p) => js_trim($p ?? ''), $parts), fn($p) => $p !== '')); }
function cut(string $s, int $max): string { return mb_strlen($s) > $max ? rtrim(mb_substr($s, 0, $max - 1)) . '…' : $s; }
/** @param array $p {address, district, city} */
function visitAddress(array $p): string { return join($p['address'], $p['district'], $p['city']); }

function requestValues(array $r): array {
  $p = $r['property'];
  $access = join(
    $p['accessPerson'] ?? ACCESS_LABEL[$r['accessBy'] ?? ''] ?? null,
    $p['entranceBell'] ? "вход и звънец: {$p['entranceBell']}" : null, $p['parkingNote'] ? "паркиране: {$p['parkingNote']}" : null,
  );
  return [
    '{номер}' => $r['number'], '{адрес}' => visitAddress($p), '{достъп}' => $access ?: 'не е уточнен',
    '{имот}' => join($p['type'] ? PROPERTY_LABEL[$p['type']] : null, $p['areaDm2'] !== null ? formatArea($p['areaDm2']) : null, $p['district'], $p['city']) ?: 'още не е уточнен',
  ];
}
/** E-mail first, SMS when there is no e-mail. */
function toClient(array $r, string $template, array $values, string $key): array {
  if ($r['client']['anonymizedAt']) return [];
  $v = ['{име}' => $r['client']['name'], '{линк}' => LINK_MARK] + $values;
  $base = ['requestId' => $r['id'], 'dedupeKey' => "$key:client"];
  if ($r['client']['email']) return [$base + ['template' => $template, 'channel' => 'email', 'recipient' => $r['client']['email'], 'values' => $v]];
  if (!isset(TEMPLATES["{$template}_sms"])) return [];
  return [$base + ['template' => "{$template}_sms", 'channel' => 'sms', 'recipient' => $r['client']['phone'], 'values' => ['{адрес}' => cut($values['{адрес}'] ?? '', 50)] + $v]];
}

/**
 * Every message the platform sends. Writes message_log rows inside the caller's transaction; returns ids for flushMessages().
 * $event: {type: request.received, requestId} | {type: appointment.confirmed|moved|cancelled|reminder, appointmentId, previousStartsAt?}
 * | {type: inspection.submitted|returned, inspectionId} (after transition(), so a second submit or return is a new message) | {type: report.ready, reportVersionId}
 */
function notify(array $event): array {
  return db()->tx(function () use ($event) {
    [$out, $custom, $phone] = [compose($event), arr(getSetting('messageTemplates')), getSetting('contactPhone')];
    $ids = [];
    foreach ($out as $m) {
      $t = TEMPLATES[$m['template']];
      $own = $custom[$m['template']] ?? ['subject' => '', 'body' => ''];
      $values = ['{телефон}' => formatPhone($phone)] + $m['values'];
      $subject = $t['channel'] === 'email' ? preg_replace('/[\s\p{Z}]+/u', ' ', fill(js_trim($own['subject']) ?: $t['subject'], $values)) : null;
      $body = fill(js_trim($own['body']) ?: $t['body'], $values);
      // An edited template must not lose the one thing the client needs from this message.
      if ($m['template'] === 'client.report_ready' && !str_contains($body, LINK_MARK)) $body .= "\n\nВижте доклада: " . LINK_MARK;
      db()->exec("INSERT INTO message_log (id, request_id, channel, template, recipient, subject, body, dedupe_key, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?) ON DUPLICATE KEY UPDATE id = id",
        [$id = uuid(), $m['requestId'], $m['channel'], $m['template'], $m['recipient'], $subject, $body, $m['dedupeKey'], now()]);
      $row = db()->one('message_log', 'dedupe_key = ?', [$m['dedupeKey']], ['id', 'status']);
      // Asking again retries a failed message and never repeats a sent one.
      if ($row['id'] !== $id && $row['status'] === 'failed') db()->update('message_log', ['status' => 'queued', 'error' => null], 'id = ?', [$row['id']]);
      if ($row['status'] !== 'sent') $ids[] = $row['id'];
    }
    return $ids;
  });
}
/** Active people with this role, the engineer of the inspection never among them. */
function staff(string $role, ?string $notId = null, ?string $id = null): array {
  return db()->select('users', 'active = 1 AND id <> ? AND (? IS NULL OR id = ?) AND EXISTS (SELECT 1 FROM roles r WHERE r.user_id = users.id AND r.role = ?)', [$notId ?? '', $id, $id, $role], ['id', 'name', 'email']);
}
function short(string $s): string { return substr(hash('sha256', $s), 0, 12); }

function compose(array $event): array {
  $type = $event['type'];
  if (str_starts_with($type, 'appointment.')) return composeVisit($event);
  if ($type === 'request.received') {
    $r = requestInfo($event['requestId']);
    $key = "$type:{$r['id']}";
    $values = requestValues($r);
    $team = getSetting('teamEmail');
    $recipients = $team ? [$team] : array_column(staff('admin'), 'email');
    $teamValues = [...$values, '{име}' => $r['client']['name'], '{телефон_клиент}' => formatPhone($r['client']['phone']), '{обаждане}' => js_trim($r['callTime'] ?? '') ?: 'не е посочено', '{бележка}' => js_trim($r['clientNote'] ?? '') ?: 'без бележка', '{линк}' => staff_link("/admin/requests/{$r['id']}")];
    return [
      ...toClient($r, 'client.request_received', $values, $key),
      ...array_map(fn($to) => ['requestId' => $r['id'], 'template' => 'team.request_received', 'channel' => 'email', 'recipient' => $to, 'values' => $teamValues, 'dedupeKey' => "$key:team:" . short($to)], $recipients),
    ];
  }
  if ($type === 'report.ready') {
    $requestId = db()->raw('SELECT i.request_id FROM report_versions v JOIN reports r ON r.id = v.report_id JOIN inspections i ON i.id = r.inspection_id WHERE v.id = ?', [$event['reportVersionId']])[0]['request_id'] ?? throw new \RuntimeException('report version is gone');
    $r = requestInfo($requestId);
    // The address is part of the key: a corrected e-mail gets its own message.
    return toClient($r, 'client.report_ready', requestValues($r), "$type:{$event['reportVersionId']}:" . short($r['client']['email'] ?? ''));
  }
  $i = db()->get('inspections', $event['inspectionId'], ['engineerId', 'reviewerId', 'returnNote', 'submittedAt', 'requestId']) ?? throw new \RuntimeException('inspection is gone');
  $engineer = db()->get('users', $i['engineerId'], ['id', 'name', 'email', 'active']);
  $toStatus = $type === 'inspection.submitted' ? 'submitted' : 'returned';
  $last = db()->one('request_events', 'request_id = ? AND to_status = ?', [$i['requestId'], $toStatus], ['id', 'note'], 'ORDER BY created_at DESC, id DESC');
  $key = "$type:{$event['inspectionId']}:" . ($last['id'] ?? ($i['submittedAt'] ? ms($i['submittedAt']) : 0));
  $values = [...requestValues(requestInfo($i['requestId'])), '{бележка}' => js_trim($i['returnNote'] ?? '') ?: (($last['note'] ?? '') ?: 'без бележка')];
  $mail = fn(array $u, string $template, string $path) =>
    ['requestId' => $i['requestId'], 'template' => $template, 'channel' => 'email', 'recipient' => $u['email'], 'values' => [...$values, '{име}' => $u['name'], '{линк}' => staff_link($path)], 'dedupeKey' => "$key:{$u['id']}"];
  if ($toStatus === 'returned') return $engineer['active'] ? [$mail($engineer, 'engineer.inspection_returned', '/engineer')] : [];
  // A second submit goes back to whoever returned it. An admin needs no mail about an inspection of their own.
  $people = $i['reviewerId'] ? staff('admin', $i['engineerId'], $i['reviewerId']) : [];
  if (!$people && $i['reviewerId'] !== $i['engineerId']) $people = staff('admin', $i['engineerId']);
  return array_map(fn($u) => $mail($u, 'reviewer.inspection_submitted', '/admin/reports'), $people);
}

function composeVisit(array $event): array {
  $type = $event['type'];
  $a = db()->get('appointments', $event['appointmentId'], ['id', 'startsAt', 'endsAt', 'sequence', 'engineerId', 'requestId']) ?? throw new \RuntimeException('appointment is gone');
  $person = fn(string $id) => db()->get('users', $id, ['id', 'name', 'email']);
  $eng = $person($a['engineerId']);
  $r = requestInfo($a['requestId']);
  $at = fn($d) => ['{дата}' => formatDate($d), '{час}' => formatTime($d)];
  $before = $type === 'appointment.moved' ? (is_string($event['previousStartsAt']) ? date_utc($event['previousStartsAt']) : $event['previousStartsAt']) : $a['startsAt'];
  $values = [...requestValues($r), ...$at($a['startsAt']), '{край}' => formatTime($a['endsAt']), '{инженер}' => $eng['name'], '{стара_дата}' => formatDate($before), '{стар_час}' => formatTime($before)];
  $engineer = fn(array $u, string $template, array $v, ?string $id = null) =>
    ['requestId' => $r['id'], 'template' => $template, 'channel' => 'email', 'recipient' => $u['email'], 'values' => [...$v, '{име}' => $u['name'], '{линк}' => staff_link('/engineer')], 'dedupeKey' => "$type:" . ($id ?? $a['id']) . ":$template:{$u['id']}"];
  $key = "$type:{$a['id']}";
  $name = substr($type, strlen('appointment.'));
  $client = toClient($r, "client.appointment_$name", $values, $key);
  if ($name === 'reminder') return $client;
  if ($name !== 'moved') return [...$client, $engineer($eng, "engineer.appointment_$name", $values)];
  $old = db()->one('appointments', "request_id = ? AND status = 'moved' AND sequence < ?", [$r['id'], $a['sequence']], ['id', 'startsAt', 'endsAt', 'engineerId'], 'ORDER BY sequence DESC');
  if (!$old || $old['engineerId'] === $eng['id']) return [...$client, $engineer($eng, 'engineer.appointment_moved', $values)];
  // Another engineer takes over: for them it is a new visit, for the previous one it is gone.
  return [
    ...$client,
    $engineer($eng, 'engineer.appointment_confirmed', $values),
    $engineer($person($old['engineerId']), 'engineer.appointment_cancelled', [...$values, ...$at($old['startsAt']), '{край}' => formatTime($old['endsAt'])], $old['id']),
  ];
}

/** Call after commit. A failed enqueue is not an error for the caller: the hourly job picks the rows up. */
function flushMessages(array $ids): void {
  foreach ($ids as $messageId)
    try { enqueue('message.send', ['messageId' => $messageId], null, $messageId); } catch (\Throwable $e) { log_error('enqueue failed', $e, ['messageId' => $messageId]); }
}
