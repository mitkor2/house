<?php
namespace HC\server\requests\update;
use HC\{AppError, V};
use function HC\{db, js_trim, now};
use function HC\domain\pricing\{priceFromGross, quote};
use function HC\domain\request_form\inRegion;
use function HC\domain\units\{parseArea, parseScaled};
use function HC\server\audit\audit;
use function HC\server\inspections\visits\refreshUnstarted;
use function HC\server\requests\access\{assertAdmin, lockRequest};
use function HC\server\settings\getSetting;
use const HC\domain\requests\{BEFORE_APPROVAL, BEFORE_VISIT};

function text(int $max): V { return V::str()->trim()->max($max, "Най-много $max знака.")->map(fn($s) => $s === '' ? null : $s); }
/** Empty = null; otherwise $parse gives a value, or null for a mistake. */
function typed(callable $parse, string $message, ?int $max = null): V {
  $s = $max ? V::str()->max($max) : V::str();
  return $s->refine(fn($v) => js_trim($v) === '' || $parse($v) !== null, $message)->map(fn($v) => js_trim($v) === '' ? null : $parse($v));
}
/** Only the fields that changed are sent, so two people filling the list do not overwrite each other. */
function detailsSchema(): V {
  static $s;
  $yesNo = V::bool()->nullable();
  return $s ??= V::obj(array_map(fn(V $x) => $x->opt(), [
    'type' => V::enum(['apartment', 'house']),
    'city' => V::str()->trim()->min(1, 'Напишете населено място.')->max(100, 'Най-много 100 знака.'),
    'district' => text(100), 'address' => text(300),
    'area' => typed(fn($s) => ($v = parseArea($s)) !== null && $v >= 100 && $v <= 1_000_000 ? $v : null, 'Напишете площта в кв.м, например 62,5.'),
    'floor' => typed(fn($s) => preg_match('/^-?\d{1,2}$/D', $s = js_trim($s)) && (int) $s >= -5 ? (int) $s : null, 'Напишете етажа с число. Партер е 0.'),
    'entranceBell' => text(200), 'accessPerson' => text(200), 'parkingNote' => text(300),
    'hasGas' => $yesNo, 'hasTerrace' => $yesNo, 'terraceEnclosed' => $yesNo, 'basementAccess' => $yesNo, 'roofAccess' => $yesNo, 'hasPlan' => $yesNo,
    'accessBy' => V::enum(['client', 'broker', 'owner'])->nullable(), 'packageId' => V::uuid()->nullable(),
    'email' => V::str()->trim()->max(200)->refine(fn($s) => $s === '' || V::safe(V::email(), $s)[0], 'Проверете имейла.')->map(fn($s) => $s ?: null),
  ]), strict: true);
}

/**
 * Saves details confirmed on the phone. The first price is filled in by itself as soon as it can be calculated;
 * a price already in the request is never touched here: see applyPrice(). @param array $a {requestId, input, actor}
 */
function updateDetails(array $a): void {
  assertAdmin($a['actor']);
  $v = V::parse(detailsSchema(), $a['input']);
  $changed = array_keys((array) $a['input']);
  if (!$changed) return;
  db()->tx(function () use ($a, $v, $changed) {
    $id = $a['requestId'];
    lockRequest($id);
    $r = db()->get('requests', $id, ['status', 'clientId', 'propertyId', 'packageId']);
    if ($r['status'] === 'cancelled') throw new AppError(409, 'Заявката е отказана и не се променя.', 'not_allowed');
    $newPackage = array_key_exists('packageId', $v);
    if ($newPackage) {
      if (!in_array($r['status'], BEFORE_VISIT, true)) throw new AppError(409, 'Огледът е започнал и пакетът не се сменя.', 'not_allowed');
      if ($v['packageId'] && !db()->count('packages', 'id = ? AND active = 1', [$v['packageId']])) throw new AppError(422, 'Изберете пакет от списъка.');
    }
    // A price agreed by phone holds for the package and property it was agreed for; after a change the admin confirms it again.
    $reopened = ($newPackage && $v['packageId'] !== $r['packageId']) || (isset($v['type']) && $v['type'] !== db()->get('properties', $r['propertyId'], ['type'])['type']);
    $property = array_diff_key($v, ['area' => 1, 'packageId' => 1, 'accessBy' => 1, 'email' => 1]) + (array_key_exists('area', $v) ? ['areaDm2' => $v['area']] : []);
    if ($property) db()->update('properties', $property, 'id = ?', [$r['propertyId']]);
    // Touching the request keeps updatedAt true for changes in the property and the client.
    db()->update('requests', array_intersect_key($v, ['packageId' => 1, 'accessBy' => 1]) + ($reopened ? ['priceManual' => false] : []) + (isset($v['city']) ? ['outOfRegion' => !inRegion($v['city'], getSetting('regions'))] : []) + ['updatedAt' => now()], 'id = ?', [$id]);
    if (!empty($v['packageId']) || isset($v['type']) || !empty($v['area'])) {
      ['agreed' => $agreed, 'current' => $current, 'canApply' => $can] = priceState($id);
      if (!$agreed && $current && $can) savePrice($a, null, $current);
    }
    refreshUnstarted($id);
    if (array_key_exists('email', $v)) db()->update('clients', ['email' => $v['email']], 'id = ?', [$r['clientId']]);
    audit($a['actor']['id'], 'request.details', 'request', $id, ['fields' => $changed]);
  });
}

function euroCents(string $s): ?int { return ($v = parseScaled(preg_replace('/€/u', '', $s, 1), 2)) !== null && $v <= 10_000_000 ? $v : null; }
function internalSchema(): V {
  static $s;
  $euro = typed(euroCents(...), 'Напишете сума в евро, например 45,50.', 20)->opt();
  return $s ??= V::obj(['internalNote' => text(4000)->opt(), 'engineerFee' => $euro, 'partnerDiscount' => $euro], strict: true);
}
/** INTERNAL note and money. Admin only, never shown to other roles or the client. @param array $a {requestId, input, actor} */
function updateInternal(array $a): void {
  assertAdmin($a['actor']);
  $v = V::parse(internalSchema(), $a['input']);
  if (!$v) return;
  db()->tx(function () use ($a, $v) {
    lockRequest($a['requestId']);
    $data = [];
    foreach (['internalNote' => 'internalNote', 'engineerFee' => 'engineerFeeCents', 'partnerDiscount' => 'partnerDiscountCents'] as $k => $column) if (array_key_exists($k, $v)) $data[$column] = $v[$k];
    db()->update('requests', $data, 'id = ?', [$a['requestId']]);
    audit($a['actor']['id'], 'request.internal', 'request', $a['requestId'], ['fields' => array_keys((array) $a['input'])]);
  });
}

/**
 * agreed: frozen at submission or last applied, null = „По запитване“. current: what today's rules give for the details as they are now.
 * missing: why current is null (package | type | area). manual: agreed by hand and still valid. canSetManual: no rule covers the package. canApply: the two differ and current may be applied.
 */
function priceState(string $requestId): array {
  $r = db()->get('requests', $requestId, ['status', 'priceManual', 'netCents', 'vatRateBp', 'grossCents', 'propertyId', 'packageId']);
  $p = db()->get('properties', $r['propertyId'], ['type', 'areaDm2']);
  $agreed = $r['netCents'] !== null && $r['vatRateBp'] !== null && $r['grossCents'] !== null ? ['netCents' => $r['netCents'], 'vatRateBp' => $r['vatRateBp'], 'grossCents' => $r['grossCents']] : null;
  $rules = $r['packageId'] ? db()->select('price_rules', 'package_id = ?', [$r['packageId']]) : [];
  $missing = !$r['packageId'] ? 'package' : (!$p['type'] ? 'type' : (in_array($p['type'], array_column($rules, 'propertyType'), true) && $p['areaDm2'] === null ? 'area' : null));
  $current = $r['packageId'] && $p['type'] && $p['areaDm2'] !== null ? quote($rules, $p['type'], $p['areaDm2'], getSetting('vatRateBp')) : null;
  // A correction goes back to „На проверка“, but the client already holds a report at the agreed price (D44).
  $open = !$missing && in_array($r['status'], BEFORE_APPROVAL, true)
    && !db()->raw('SELECT 1 FROM report_versions v JOIN reports r ON r.id = v.report_id JOIN inspections i ON i.id = r.inspection_id WHERE i.request_id = ? LIMIT 1', [$requestId]);
  $manual = $r['priceManual'] && $agreed !== null;
  return ['agreed' => $agreed, 'current' => $current, 'missing' => $missing, 'manual' => $manual, 'canSetManual' => $open && !$current, 'canApply' => $open && $agreed !== $current && !($manual && !$current)];
}
function priceChanged(): AppError { return new AppError(409, 'Цената се промени, докато я гледахте. Проверете я отново.', 'price_changed'); }

function savePrice(array $a, ?array $from, ?array $to): void {
  db()->update('requests', ($to ?? ['netCents' => null, 'vatRateBp' => null, 'grossCents' => null]) + ['priceManual' => false], 'id = ?', [$a['requestId']]);
  audit($a['actor']['id'], 'request.price_applied', 'request', $a['requestId'], ['fromGrossCents' => $from['grossCents'] ?? null, 'toGrossCents' => $to['grossCents'] ?? null]);
}
/** The admin explicitly replaces the frozen price. `expectedGrossCents` is what the screen showed. @param array $a {requestId, expectedGrossCents, actor} */
function applyPrice(array $a): void {
  assertAdmin($a['actor']);
  db()->tx(function () use ($a) {
    lockRequest($a['requestId']);
    ['agreed' => $agreed, 'current' => $current, 'canApply' => $canApply] = priceState($a['requestId']);
    if (($current['grossCents'] ?? null) !== $a['expectedGrossCents']) throw priceChanged();
    if (!$canApply) throw new AppError(409, 'Няма нова цена за прилагане.', 'not_allowed');
    savePrice($a, $agreed, $current);
  });
}
/** The price agreed by phone, VAT included, for a package without a price rule. @param array $a {requestId, price, expectedGrossCents, actor} */
function setManualPrice(array $a): void {
  assertAdmin($a['actor']);
  $gross = V::parse(V::obj(['price' => V::str()->max(20)->refine(fn($s) => euroCents($s) > 0, 'Напишете цена в евро, например 250 или 250,50.')->map(euroCents(...))]), ['price' => $a['price']])['price'];
  db()->tx(function () use ($a, $gross) {
    lockRequest($a['requestId']);
    ['agreed' => $agreed, 'canSetManual' => $can] = priceState($a['requestId']);
    if (($agreed['grossCents'] ?? null) !== $a['expectedGrossCents']) throw priceChanged();
    if (!$can) throw new AppError(409, 'Цената на тази заявка не се въвежда ръчно.', 'not_allowed');
    db()->update('requests', priceFromGross($gross, getSetting('vatRateBp')) + ['priceManual' => true], 'id = ?', [$a['requestId']]);
    audit($a['actor']['id'], 'request.price_agreed', 'request', $a['requestId'], ['fromGrossCents' => $agreed['grossCents'] ?? null, 'toGrossCents' => $gross]);
  });
}
