<?php
namespace HC\server\requests\submit;
use HC\{AppError, V};
use function HC\{db, hash_token, now, track_token, uuid};
use function HC\domain\phone\normalizePhone;
use function HC\domain\request_form\{callRequestSchema, siteRequestSchema};
use function HC\domain\time\sofiaToday;
use function HC\server\audit\audit;
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\rate_limit\enforce;
use function HC\server\requests\access\assertAdmin;
use const HC\domain\request_form\{BY_PHONE, CONSENT_VERSION};

/** Gap-free yearly number. The row lock makes parallel submissions wait for each other. Call it inside db()->tx(). */
function nextRequestNumber(?\DateTimeInterface $now = null): string {
  $year = (int) substr(sofiaToday($now), 0, 4);
  db()->exec('INSERT INTO number_sequences (year, last) VALUES (?, 1) ON DUPLICATE KEY UPDATE last = last + 1', [$year]);
  return sprintf('HC-%d-%04d', $year, db()->raw('SELECT last FROM number_sequences WHERE year = ? FOR UPDATE', [$year])[0]['last']);
}

/**
 * One new request with a client and an empty property: the rest is filled in during the call. Call it inside db()->tx().
 * @param array $c {name, phone, note} @param array $o {source, consentVersion, actorId?, packageId?, partner?, notes?}
 */
function createRequest(array $c, array $o): array {
  $id = uuid();
  $token = track_token($id);
  // Locks the client row, so two parallel submissions from one phone see each other below.
  db()->exec('INSERT INTO clients (id, name, phone, created_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE phone = VALUES(phone)', [uuid(), $c['name'], $c['phone'], now()]);
  $client = db()->one('clients', 'phone = ?', [$c['phone']], ['id', 'name']);
  $notes = $o['notes'] ?? [];
  // Anyone can type a known phone; the stored name stays.
  if ($client['name'] !== $c['name']) array_unshift($notes, "В заявката е посочено друго име: {$c['name']}");
  $original = db()->one('requests', 'client_id = ? AND created_at >= ?', [$client['id'], now()->modify('-1 day')], ['id'], 'ORDER BY created_at');
  $number = nextRequestNumber();
  db()->insert('requests', [
    'id' => $id, 'number' => $number, 'status' => 'new', 'clientId' => $client['id'], 'propertyId' => db()->insert('properties', ['city' => ''])['id'],
    'packageId' => $o['packageId'] ?? null, 'partnerId' => $o['partner']['id'] ?? null, 'partnerDiscountCents' => $o['partner']['discountCents'] ?? null,
    'preferredSlots' => [], 'clientNote' => $c['note'] ?: null, 'internalNote' => implode("\n", $notes) ?: null,
    'consentAt' => now(), 'consentVersion' => $o['consentVersion'], 'source' => $o['source'], 'duplicateOfId' => $original['id'] ?? null, 'trackTokenHash' => hash_token($token),
  ]);
  db()->insert('request_events', ['requestId' => $id, 'toStatus' => 'new', 'actorId' => $o['actorId'] ?? null]);
  return ['id' => $id, 'number' => $number, 'token' => $token];
}

/** „Оставете телефон“ on the public site. @return array {number, trackPath}: shown to the person who submitted, nothing internal */
function submitRequest(mixed $raw): array {
  $d = V::parse(siteRequestSchema(), $raw);
  // Say so openly: if a browser filled the hidden field for a real person, they must not leave with a false number.
  if ($d['extra'] !== '') throw new AppError(422, 'Заявката не беше приета. Моля, обадете ни се по телефона.', 'rejected');
  $phone = normalizePhone($d['phone']);
  enforce('request-phone', $phone, 5, 86_400);
  [$r, $messageIds] = db()->tx(function () use ($d, $phone) {
    // A package that is no longer offered must not stop anybody from leaving a phone.
    $pkg = in_array($d['package'], ['basic', 'detailed', 'full'], true) ? db()->one('packages', 'level = ? AND active = 1', [$d['package']], ['id']) : null;
    $ref = $d['ref'];
    $partner = $ref !== '' ? db()->one('partners', 'code IN (?) AND active = 1', [[$ref, mb_strtoupper($ref), mb_strtolower($ref)]], ['id', 'discountCents']) : null;
    $r = createRequest(['phone' => $phone] + $d, [
      'source' => $partner ? 'partner' : 'site', 'consentVersion' => CONSENT_VERSION, 'packageId' => $pkg['id'] ?? null, 'partner' => $partner,
      'notes' => $ref !== '' && !$partner ? ["Непознат или спрян код на партньор: $ref"] : [],
    ]);
    return [$r, notify(['type' => 'request.received', 'requestId' => $r['id']])];
  });
  // The request is saved. A sleeping queue must not look like a failure; queued rows are picked up later.
  flushMessages($messageIds);
  return ['number' => $r['number'], 'trackPath' => "/z/{$r['token']}"];
}

/** Written down by an admin during a phone call. Nobody is notified: the client is on the line. @param array $a {input, actor} */
function addCallRequest(array $a): array {
  assertAdmin($a['actor']);
  $d = V::parse(callRequestSchema(), $a['input']);
  return db()->tx(function () use ($a, $d) {
    ['id' => $id] = createRequest(['phone' => normalizePhone($d['phone'])] + $d, ['source' => 'phone', 'consentVersion' => BY_PHONE, 'actorId' => $a['actor']['id']]);
    audit($a['actor']['id'], 'request.added', 'request', $id);
    return ['id' => $id];
  });
}
