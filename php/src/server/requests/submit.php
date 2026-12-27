<?php
namespace HC\server\requests\submit;
use HC\{AppError, V};
use function HC\{date_utc, db, hash_token, now, track_token, uuid};
use function HC\domain\phone\normalizePhone;
use function HC\domain\pricing\quote;
use function HC\domain\request_form\{addressKey, inRegion, submissionSchema};
use function HC\domain\time\sofiaToday;
use function HC\domain\units\parseArea;
use function HC\server\messaging\notify\{flushMessages, notify};
use function HC\server\rate_limit\enforce;
use function HC\server\settings\getSetting;
use const HC\domain\request_form\CONSENT_VERSION;

/** Gap-free yearly number. The row lock makes parallel submissions wait for each other. Call it inside db()->tx(). */
function nextRequestNumber(?\DateTimeInterface $now = null): string {
  $year = (int) substr(sofiaToday($now), 0, 4);
  db()->exec('INSERT INTO number_sequences (year, last) VALUES (?, 1) ON DUPLICATE KEY UPDATE last = last + 1', [$year]);
  return sprintf('HC-%d-%04d', $year, db()->raw('SELECT last FROM number_sequences WHERE year = ? FOR UPDATE', [$year])[0]['last']);
}

/** @return array {number, trackPath, grossCents}: shown to the person who submitted, nothing internal */
function submitRequest(mixed $raw): array {
  $d = V::parse(submissionSchema(['today' => sofiaToday(), 'workingDays' => getSetting('workingHours')['days']]), $raw);
  // Say so openly: if a browser filled the hidden field for a real person, they must not leave with a false number.
  if ($d['extra'] !== '') throw new AppError(422, 'Заявката не беше приета. Моля, обадете ни се по телефона.', 'rejected');
  $phone = normalizePhone($d['phone']);
  $email = mb_strtolower($d['email']) ?: null;
  enforce('request-phone', $phone, 5, 86_400);
  // The confirmation goes to whatever address was typed: it must not become a way to flood a stranger.
  if ($email) enforce('request-email', $email, 5, 86_400);

  $areaDm2 = parseArea($d['area']);
  $id = uuid();
  $token = track_token($id);
  $or = fn(string $s) => $s === '' ? null : $s;

  [$number, $grossCents, $messageIds] = db()->tx(function () use ($d, $phone, $email, $areaDm2, $id, $token, $or) {
    // Locks the client row, so two parallel submissions from one phone see each other below.
    db()->exec('INSERT INTO clients (id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE phone = VALUES(phone)', [uuid(), $d['name'], $phone, $email, now()]);
    $client = db()->one('clients', 'phone = ?', [$phone], ['id', 'name', 'email']);
    $notes = [];
    // Anyone can type a known phone; the stored contact stays until a person of the team confirms the change.
    if ($client['name'] !== $d['name']) $notes[] = "В заявката е посочено друго име: {$d['name']}";
    if ($email && $client['email'] !== $email) $notes[] = "В заявката е посочен друг имейл: $email";

    $pkg = $d['package'] === 'unsure' ? null : db()->one('packages', 'level = ? AND active = 1', [$d['package']], ['id']);
    if ($d['package'] !== 'unsure' && !$pkg) throw new AppError(422, 'Този пакет вече не се предлага. Изберете друг.', 'package_gone');
    $price = $pkg ? quote(db()->select('price_rules', 'package_id = ?', [$pkg['id']]), $d['propertyType'], $areaDm2, getSetting('vatRateBp')) : null;

    $ref = $d['ref'];
    $partner = $ref !== '' ? db()->one('partners', 'code IN (?) AND active = 1', [[$ref, mb_strtoupper($ref), mb_strtolower($ref)]], ['id', 'discountCents']) : null;
    if ($ref !== '' && !$partner) $notes[] = "Непознат или спрян код на партньор: $ref";

    $here = addressKey($d);
    $original = null;
    foreach (db()->raw('SELECT q.id, p.city, p.district, p.address FROM requests q JOIN properties p ON p.id = q.property_id WHERE q.client_id = ? AND q.created_at >= ? ORDER BY q.created_at', [$client['id'], now()->modify('-1 day')]) as $r)
      if (addressKey($r) === $here) { $original = $r['id']; break; }

    $number = nextRequestNumber();
    $propertyId = db()->insert('properties', [
      'type' => $d['propertyType'], 'city' => $d['city'], 'district' => $or($d['district']), 'address' => $or($d['address']), 'areaDm2' => $areaDm2,
      'floor' => $d['propertyType'] === 'apartment' ? (int) $d['floor'] : null, 'stage' => $d['stage'], 'construction' => $d['construction'],
      'roomsCount' => (int) $d['rooms'], 'listingUrl' => $or($d['listingUrl']),
    ])['id'];
    db()->insert('requests', [
      'id' => $id, 'number' => $number, 'status' => 'new', 'clientId' => $client['id'], 'propertyId' => $propertyId, 'packageId' => $pkg['id'] ?? null, 'partnerId' => $partner['id'] ?? null,
      'netCents' => $price['netCents'] ?? null, 'vatRateBp' => $price['vatRateBp'] ?? null, 'grossCents' => $price['grossCents'] ?? null, 'partnerDiscountCents' => $partner['discountCents'] ?? null,
      'preferredSlots' => $d['asap'] ? [] : $d['slots'], 'asap' => $d['asap'], 'signingDeadline' => $d['signingDeadline'] !== '' ? date_utc($d['signingDeadline']) : null,
      'accessBy' => $d['accessBy'], 'callTime' => $or($d['callTime']), 'contactRole' => $d['contactRole'], 'clientNote' => $or($d['note']), 'internalNote' => $or(implode("\n", $notes)),
      'consentAt' => now(), 'consentVersion' => CONSENT_VERSION, 'outOfRegion' => !inRegion($d['city'], getSetting('regions')), 'duplicateOfId' => $original,
      'source' => $partner ? 'partner' : 'site', 'trackTokenHash' => hash_token($token),
    ]);
    db()->insert('request_events', ['requestId' => $id, 'toStatus' => 'new']);
    return [$number, $price['grossCents'] ?? null, notify(['type' => 'request.received', 'requestId' => $id])];
  });
  // The request is saved. A sleeping queue must not look like a failure; queued rows are picked up later.
  flushMessages($messageIds);
  return ['number' => $number, 'trackPath' => "/z/$token", 'grossCents' => $grossCents];
}
