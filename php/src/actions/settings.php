<?php
namespace HC;
use HC\server\config\{checklist as versions, people, prices, recommendations as library};
use function HC\domain\phone\normalizePhone;
use function HC\domain\units\{parseArea, parseScaled};
use function HC\server\auth\session\requireUser;
use function HC\server\config\common\{emailField, euroOrNull, intField, lines, publicText};
use function HC\server\config\general\saveSettings;
use function HC\server\messaging\templates\unknownPlaceholders;
use function HC\server\settings\getSetting;
use const HC\domain\messages\TEMPLATES;

$id = fn(mixed $v): string => V::parse(V::uuid(), $v);
$s = fn(FormData $f, string $k): string => $f->get($k) ?? '';
$on = fn(FormData $f, string $k): bool => $f->get($k) === 'on';
/** Every change: admin only, then refresh what is on screen. $fn(actorId) returns {message?, secret?} or nothing. */
$change = fn(callable $fn): array => action(function () use ($fn) {
  $user = requireUser('admin');
  $r = $fn($user['id']);
  refresh();
  return $r;
});
$edit = fn(mixed $versionId, array $patch) => $change(fn($actor) => versions\editDraft($actor, $id($versionId), $patch));
$person = fn(FormData $f): array => [
  'name' => $s($f, 'name'), 'email' => $s($f, 'email'), 'phone' => $s($f, 'phone'), 'roles' => $f->getAll('roles'),
  'feeCents' => V::parse(V::obj(['fee' => euroOrNull()]), ['fee' => $s($f, 'fee')])['fee'],
];
$a = 'admin/settings/actions';

return [
  // Prices
  "$a.savePackageAction" => fn($packageId, FormData $f) => $change(function ($actor) use ($packageId, $f, $id, $s, $on) {
    $min = V::parse(V::obj(['durationMin' => intField(15, 600)]), ['durationMin' => $s($f, 'durationMin')])['durationMin'];
    prices\savePackage($actor, $id($packageId), [
      'name' => $s($f, 'name'), 'audience' => $s($f, 'audience'), 'durationLabel' => $s($f, 'durationLabel'), 'durationMin' => $min, 'includes' => lines($f->get('includes')), 'featured' => $on($f, 'featured'), 'active' => $on($f, 'active'),
    ]);
  }),
  "$a.savePriceRulesAction" => fn($packageId, FormData $f) => $change(function ($actor) use ($packageId, $f, $id) {
    [$types, $over, $upTo, $net] = array_map(fn($k) => array_map(js_trim(...), $f->getAll($k)), ['propertyType', 'over', 'upTo', 'net']);
    $area = function (string $v, int $row): ?int {
      if ($v === '') return null;
      return parseArea($v) ?: throw new AppError(422, "Ред $row: проверете площта.", 'invalid');
    };
    $rows = [];
    foreach ($types as $i => $propertyType) {
      // A row without a price is a removed row.
      if (($net[$i] ?? '') === '') continue;
      $netCents = parseScaled($net[$i], 2) ?: throw new AppError(422, 'Ред ' . ($i + 1) . ': проверете цената.', 'invalid');
      $rows[] = ['propertyType' => $propertyType, 'areaOverDm2' => $area($over[$i] ?? '', $i + 1), 'areaUpToDm2' => $area($upTo[$i] ?? '', $i + 1), 'netCents' => $netCents];
    }
    prices\savePriceRules($actor, $id($packageId), $rows);
  }),
  "$a.saveVat" => fn(FormData $f) => $change(function ($actor) use ($f, $s) {
    $vat = parseScaled($s($f, 'vat'), 2);
    if ($vat === null || $vat > 10000) throw new AppError(422, 'Напишете процент между 0 и 100.', 'invalid');
    saveSettings($actor, ['vatRateBp' => $vat]);
  }),

  // Work
  "$a.saveWork" => fn(FormData $f) => $change(function ($actor) use ($f, $s) {
    $clock = V::re('/^([01]\d|2[0-3]):[0-5]\d$/D', 'Изберете час.');
    $d = V::parse(V::obj(['days' => V::arr(V::re('/^[1-7]$/D')->map(fn($x) => (int) $x))->min(1, 'Изберете поне един ден.'), 'from' => $clock, 'to' => $clock, 'travel' => intField(0, 480)])
      ->refine(fn($x) => $x['from'] < $x['to'], 'Краят трябва да е след началото.', 'to'), ['days' => $f->getAll('days'), 'from' => $s($f, 'from'), 'to' => $s($f, 'to'), 'travel' => $s($f, 'travel')]);
    sort($d['days']);
    saveSettings($actor, ['workingHours' => ['days' => $d['days'], 'from' => $d['from'], 'to' => $d['to']], 'travelMinutes' => $d['travel']]);
  }),
  "$a.saveRegions" => fn(FormData $f) => $change(function ($actor) use ($f) {
    $regions = array_values(array_unique(array_map(fn($x) => mb_substr(mb_strtolower($x), 0, 80), lines($f->get('regions')))));
    if (!$regions) throw new AppError(422, 'Напишете поне един регион.', 'invalid');
    saveSettings($actor, ['regions' => $regions]);
  }),

  // Company, report, data
  "$a.saveCompany" => fn(FormData $f) => $change(function ($actor) use ($f, $s) {
    $shape = [
      'name' => publicText(200), 'uic' => V::str()->trim()->match('/^(\d{9}|\d{13})?$/D', 'ЕИК е 9 или 13 цифри.'), 'address' => publicText(300), 'phone' => publicText(60), 'email' => emailField('Проверете имейла.', true),
      'contactPhone' => V::str()->refine(fn($v) => normalizePhone($v) !== null, 'Проверете телефона.')->map(normalizePhone(...)),
      'teamEmail' => emailField('Проверете имейла.', true),
    ];
    $raw = [];
    foreach (array_keys($shape) as $k) $raw[$k] = $s($f, $k);
    $d = V::parse(V::obj($shape), $raw);
    $company = array_diff_key($d, ['contactPhone' => 1, 'teamEmail' => 1]);
    saveSettings($actor, ['company' => $company, 'contactPhone' => $d['contactPhone'], 'teamEmail' => $d['teamEmail']]);
  }),
  "$a.saveReport" => fn(FormData $f) => $change(function ($actor) use ($f, $s) {
    saveSettings($actor, V::parse(V::obj(['reportScopeText' => publicText(4000, 20), 'reportLinkDays' => intField(1, 3650)]), ['reportScopeText' => $s($f, 'reportScopeText'), 'reportLinkDays' => $s($f, 'reportLinkDays')]));
  }),
  "$a.saveRetention" => fn(FormData $f) => $change(function ($actor) use ($f, $s) {
    $raw = js_trim($s($f, 'retentionMonths'));
    saveSettings($actor, $raw !== '' ? V::parse(V::obj(['retentionMonths' => intField(1, 240)]), ['retentionMonths' => $raw]) : ['retentionMonths' => null]);
  }),

  // Messages
  "$a.saveTemplate" => fn($key, FormData $f) => $change(function ($actor) use ($key, $f, $s) {
    $template = is_string($key) ? TEMPLATES[$key] ?? null : null;
    if (!$template) throw not_found();
    $known = fn(string $v) => unknownPlaceholders($key, $v) === [];
    $all = arr(getSetting('messageTemplates'));
    if ($s($f, 'mode') === 'default') unset($all[$key]);
    else $all[$key] = V::parse(V::obj([
      'subject' => $template['channel'] === 'sms' ? V::literal('') : publicText(200, 1)->refine($known, 'Има непозната дума в скоби { }.'),
      'body' => publicText(4000, 5)->refine($known, 'Има непозната дума в скоби { }.'),
    ]), ['subject' => $s($f, 'subject'), 'body' => $s($f, 'body')]);
    saveSettings($actor, ['messageTemplates' => obj($all)]);
  }),

  // People
  "$a.createPersonAction" => fn(FormData $f) => $change(fn($actor) => [
    'message' => 'Готово. Дайте тази временна парола лично. Няма да я покажем пак.', 'secret' => people\createPerson($actor, $person($f))['password'],
  ]),
  "$a.updatePersonAction" => fn($personId, FormData $f) => $change(fn($actor) => people\updatePerson($actor, $id($personId), $person($f))),
  "$a.setActiveAction" => fn($personId, $active) => $change(fn($actor) => people\setPersonActive($actor, $id($personId), V::parse(V::bool(), $active))),
  "$a.resetPasswordAction" => fn($personId) => $change(fn($actor) => [
    'message' => 'Нова временна парола. Старата вече не важи. Няма да я покажем пак.', 'secret' => people\resetPassword($actor, $id($personId)),
  ]),
  "$a.resetSecondFactorAction" => fn($personId) => $change(function ($actor) use ($personId, $id) {
    people\resetSecondFactor($actor, $id($personId));
    return ['message' => 'Готово. При следващия вход ще се настрои ново приложение.'];
  }),

  // Recommendations
  "$a.saveRecommendationAction" => fn($recommendationId, FormData $f) => $change(fn($actor) => library\saveRecommendation($actor, $recommendationId ? $id($recommendationId) : null, [
    'matchKey' => $s($f, 'matchKey'), 'title' => $s($f, 'title'), 'text' => $s($f, 'text'), 'specialist' => $s($f, 'specialist'), 'due' => $s($f, 'due'), 'active' => $on($f, 'active'),
  ])),
  "$a.deleteRecommendationAction" => fn($recommendationId) => $change(fn($actor) => library\deleteRecommendation($actor, $id($recommendationId))),

  // Checklist
  "$a.openDraftAction" => fn() => action(function () {
    $user = requireUser('admin');
    throw new Redirect('/admin/settings/checklist/' . versions\openDraft($user['id']));
  }),
  "$a.approveAction" => fn($versionId, $kind, $key, $field, $approved) => $edit($versionId, ['op' => 'approve', 'kind' => $kind, 'key' => $key, 'field' => $field, 'approved' => $approved]),
  "$a.editItemAction" => fn($versionId, $key, FormData $f) => $edit($versionId, [
    'op' => 'item', 'key' => $key, 'label' => $s($f, 'label'), 'enabled' => $on($f, 'enabled'), 'minPackage' => $s($f, 'minPackage'), 'onNo' => $s($f, 'onNo'), 'severity' => $s($f, 'severity'), 'options' => lines($f->get('options')),
  ]),
  "$a.editSectionAction" => fn($versionId, $key, FormData $f) => $edit($versionId, ['op' => 'section', 'key' => $key, 'title' => $s($f, 'title'), 'enabled' => $on($f, 'enabled'), 'minPackage' => $s($f, 'minPackage')]),
  "$a.addItemAction" => fn($versionId, $group, FormData $f) => $edit($versionId, ['op' => 'add', 'group' => $group, 'label' => $s($f, 'label'), 'type' => $s($f, 'type'), 'minPackage' => $s($f, 'minPackage'), 'options' => lines($f->get('options'))]),
  "$a.editRuleAction" => function ($versionId, $key, FormData $f) use ($edit, $s, $on) {
    $params = [];
    foreach ($f->all() as $k => $v) {
      if (!str_starts_with((string) $k, 'params.')) continue;
      $n = str_replace(',', '.', js_trim($v));
      // Whole numbers stay integers, so an unchanged 2600 is not written as 2600.0.
      $params[substr($k, 7)] = !is_numeric($n) ? null : ((float) $n === floor((float) $n) && abs((float) $n) < 1e15 ? (int) (float) $n : (float) $n);
    }
    return $edit($versionId, ['op' => 'rule', 'key' => $key, 'text' => $s($f, 'text'), 'norm' => $s($f, 'norm'), 'confirmed' => $on($f, 'confirmed'), 'params' => obj($params)]);
  },
  "$a.publishAction" => fn($versionId, FormData $f) => action(function () use ($versionId, $f, $id, $s) {
    $user = requireUser('admin');
    versions\publishDraft($user['id'], $id($versionId), $s($f, 'label'));
    throw new Redirect('/admin/settings/checklist');
  }),
  "$a.discardAction" => fn($versionId) => action(function () use ($versionId, $id) {
    $user = requireUser('admin');
    versions\discardDraft($user['id'], $id($versionId));
    throw new Redirect('/admin/settings/checklist');
  }),
];
