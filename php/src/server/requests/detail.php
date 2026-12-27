<?php
namespace HC\server\requests\detail;
use HC\V;
use function HC\{arr, db};
use function HC\domain\time\{formatDateTime, formatTime};
use function HC\domain\units\formatEuro;
use function HC\server\requests\access\isErased;
use function HC\server\requests\update\priceState;
use const HC\domain\labels\{CALL_OUTCOME_LABEL, STATUS_LABEL};
use const HC\server\messaging\templates\TEMPLATES;

/** Everything the call screen shows. ADMIN ONLY: contains internal money and the internal note. */
function loadRequest(string $id): ?array {
  if (!V::safe(V::uuid(), $id)[0]) return null;
  $r = db()->get('requests', $id, ['id', 'number', 'status', 'packageId', 'preferredSlots', 'asap', 'signingDeadline', 'accessBy', 'callTime', 'contactRole', 'clientNote', 'internalNote', 'engineerFeeCents', 'partnerDiscountCents',
    'outOfRegion', 'source', 'noAnswerCount', 'needsDecision', 'callAt', 'cancelReason', 'createdAt', 'trackTokenHash', 'clientId', 'propertyId', 'partnerId', 'duplicateOfId']);
  if (!$r) return null;
  $appointments = array_map(fn($a) => array_diff_key($a, ['engineerId' => 1]) + ['engineer' => db()->get('users', $a['engineerId'], ['name'])],
    db()->select('appointments', 'request_id = ?', [$id], ['id', 'startsAt', 'endsAt', 'status', 'createdAt', 'createdById', 'engineerId'], 'ORDER BY created_at'));
  $inspection = db()->one('inspections', 'request_id = ?', [$id], ['id']);
  if ($inspection) {
    $report = db()->one('reports', 'inspection_id = ?', [$inspection['id']], ['id']);
    $inspection['report'] = $report ? $report + ['_count' => ['versions' => db()->count('report_versions', 'report_id = ?', [$report['id']])]] : null;
  }
  return array_diff_key($r, ['trackTokenHash' => 1, 'clientId' => 1, 'propertyId' => 1, 'partnerId' => 1, 'duplicateOfId' => 1]) + [
    'client' => db()->get('clients', $r['clientId'], ['id', 'name', 'phone', 'email']),
    'property' => array_diff_key(db()->get('properties', $r['propertyId']), ['id' => 1]),
    'package' => db()->get('packages', $r['packageId'], ['id', 'name', 'durationMin']),
    'partner' => db()->get('partners', $r['partnerId'], ['name', 'discountCents']),
    'duplicateOf' => db()->get('requests', $r['duplicateOfId'], ['id', 'number']),
    'duplicates' => db()->select('requests', 'duplicate_of_id = ?', [$id], ['id', 'number']),
    'inspection' => $inspection, 'appointments' => $appointments, 'erased' => isErased($r),
    'packages' => db()->select('packages', 'active = 1 OR id = ?', [$r['packageId'] ?? ''], ['id', 'name'], 'ORDER BY sort_order'),
    'price' => priceState($id), 'history' => loadHistory($id, $appointments),
    'earlier' => db()->select('requests', 'client_id = ? AND id <> ?', [$r['clientId'], $id], ['id', 'number', 'status'], 'ORDER BY created_at DESC LIMIT 5'),
  ];
}

/** @return array<array{key:string,at:\DateTimeImmutable,title:string,note:?string,who:?string}> */
function loadHistory(string $requestId, array $appointments): array {
  $of = fn(string $table, array $fields) => db()->select($table, 'request_id = ?', [$requestId], $fields);
  $names = array_column(db()->select('users', '1', [], ['id', 'name']), 'name', 'id');
  $who = fn(?string $id) => $id ? $names[$id] ?? null : 'Системата';
  $money = fn(mixed $v) => is_int($v) ? formatEuro($v) : 'по запитване';
  $items = [];
  $add = function (string $key, $at, string $title, ?string $note = null, ?string $by = null) use (&$items) { $items[] = ['key' => $key, 'at' => $at, 'note' => $note, 'who' => $by, 'title' => $title]; };
  foreach ($of('request_events', ['id', 'actorId', 'fromStatus', 'toStatus', 'note', 'createdAt']) as $e)
    $add($e['id'], $e['createdAt'], $e['fromStatus'] ? STATUS_LABEL[$e['fromStatus']] . ' → ' . STATUS_LABEL[$e['toStatus']] : 'Подадена заявка', $e['note'], $who($e['actorId']));
  foreach ($of('call_attempts', ['id', 'actorId', 'outcome', 'callbackAt', 'note', 'createdAt']) as $c)
    $add($c['id'], $c['createdAt'], 'Обаждане: ' . CALL_OUTCOME_LABEL[$c['outcome']] . ($c['callbackAt'] ? ', ' . formatDateTime($c['callbackAt']) : ''), $c['note'], $who($c['actorId']));
  $moved = false;
  foreach ($appointments as $a) {
    $add($a['id'], $a['createdAt'], ($moved ? 'Преместен час' : 'Запазен час') . ': ' . formatDateTime($a['startsAt']) . ' до ' . formatTime($a['endsAt']) . ", {$a['engineer']['name']}",
      ['moved' => 'Този час вече не важи', 'cancelled' => 'Часът е отменен'][$a['status']] ?? null, $who($a['createdById']));
    $moved = $moved || $a['status'] === 'moved';
  }
  foreach ($of('message_log', ['id', 'channel', 'template', 'subject', 'status', 'createdAt']) as $m)
    $add($m['id'], $m['createdAt'], ($m['channel'] === 'sms' ? 'SMS' : 'Имейл') . ': ' . ($m['subject'] ?? str_replace(' (SMS)', '', TEMPLATES[$m['template']]['label'] ?? $m['template'])) . ' (' . ['queued' => 'чака изпращане', 'sent' => 'изпратен', 'failed' => 'неуспешен'][$m['status']] . ')');
  foreach (db()->select('audit_log', "entity = 'request' AND entity_id = ? AND action IN ('request.price_applied', 'request.price_agreed', 'request.keep_calling')", [$requestId], ['id', 'actorId', 'action', 'details', 'createdAt']) as $p) {
    $d = arr($p['details']);
    $add("a{$p['id']}", $p['createdAt'], $p['action'] === 'request.keep_calling' ? 'Решение: продължаваме с обажданията'
      : ($p['action'] === 'request.price_agreed' ? 'Договорена цена' : 'Нова цена') . ': ' . $money($d['toGrossCents'] ?? null) . ' (преди ' . $money($d['fromGrossCents'] ?? null) . ')', null, $who($p['actorId']));
  }
  usort($items, fn($x, $y) => $y['at'] <=> $x['at']);
  return $items;
}
