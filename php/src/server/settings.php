<?php
namespace HC\server\settings;
use HC\V;
use function HC\db;

const REGIONS = ['софия', 'софийска област', 'перник', 'банкя', 'божурище', 'костинброд', 'сливница', 'самоков', 'елин пелин', 'своге', 'ботевград', 'ихтиман', 'костенец', 'правец', 'етрополе', 'пирдоп', 'златица', 'драгоман', 'годеч', 'долна баня', 'нови искър', 'бухово'];
const SCOPE_TEXT = 'Докладът описва видимото състояние на достъпните части в деня на огледа. Не разглобяваме елементи и не местим мебели. Скритите инсталации и конструкции не са част от огледа.';

/** Every admin-editable setting: [schema, default]. Empty strings mean "за попълване". */
function settings(): array {
  static $s;
  $text = V::str()->max(4000);
  return $s ??= [
    'vatRateBp' => [V::int()->min(0)->max(10000), 2000],
    'workingHours' => [V::obj(['days' => V::arr(V::int()->min(1)->max(7)), 'from' => V::str(), 'to' => V::str()]), ['days' => [1, 2, 3, 4, 5, 6], 'from' => '09:00', 'to' => '19:00']],
    'travelMinutes' => [V::int()->min(0)->max(480), 45],
    'regions' => [V::arr(V::str()), REGIONS],
    'retentionMonths' => [V::int()->min(1)->max(240)->nullable(), null],
    'reportLinkDays' => [V::int()->min(1)->max(3650), 365],
    'contactPhone' => [V::str(), '+359884547882'],
    'company' => [V::obj(['name' => $text, 'uic' => $text, 'address' => $text, 'phone' => $text, 'email' => $text]), ['name' => '', 'uic' => '', 'address' => '', 'phone' => '', 'email' => '']],
    'teamEmail' => [V::str(), ''],
    'reportScopeText' => [$text, SCOPE_TEXT],
    'aiSuggestions' => [V::bool(), false],
    'messageTemplates' => [V::rec(V::str(), V::obj(['subject' => V::str()->max(200), 'body' => $text])), new \stdClass],
  ];
}
function getSetting(string $key): mixed {
  [$schema, $default] = settings()[$key];
  $row = db()->one('settings', '`key` = ?', [$key]);
  return $row ? V::parse($schema, $row['value']) : $default;
}
function setSetting(string $key, mixed $value): void {
  $v = V::parse(settings()[$key][0], $value);
  if ($v === null) { db()->delete('settings', '`key` = ?', [$key]); return; }
  if (!db()->update('settings', ['value' => $v], '`key` = ?', [$key])) db()->insert('settings', ['key' => $key, 'value' => $v]);
}
