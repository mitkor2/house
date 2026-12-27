<?php
namespace HC\server\requests\track;
use function HC\{date_utc, db, hash_token};

/** Steps a client can see. Internal states (returned for rework, second opinion) look the same from outside. */
const STAGE = ['new' => 0, 'calling' => 1, 'no_answer' => 1, 'scheduled' => 2, 'in_progress' => 3, 'submitted' => 4, 'in_review' => 4, 'returned' => 4, 'approved' => 4, 'sent' => 5, 'closed' => 5, 'cancelled' => -1];
const PREPARING = ['Подготвяме доклада', 'Огледът е направен. Втори експерт проверява доклада, преди да го получите.'];
const TEXT = [
  'new' => ['Получихме заявката', 'Ще Ви се обадим, за да уточним точния час.'],
  'calling' => ['Предстои обаждане', 'Ще Ви се обадим, за да уточним точния час.'],
  'no_answer' => ['Търсихме Ви', 'Не успяхме да се чуем. Ще опитаме пак. Може и Вие да ни се обадите.'],
  'scheduled' => ['Часът е потвърден', 'Инженерът ще дойде на адреса в уговореното време.'],
  'in_progress' => ['Огледът е в ход', 'Инженерът проверява имота.'],
  'submitted' => PREPARING, 'in_review' => PREPARING, 'returned' => PREPARING,
  'approved' => ['Докладът е готов', 'Ще го получите съвсем скоро на имейла си.'],
  'sent' => ['Докладът е изпратен', 'Изпратихме Ви личен линк. Ако не го намирате, обадете ни се.'],
  'closed' => ['Заявката е приключена', 'Благодарим Ви. При въпроси по доклада ни се обадете.'],
  'cancelled' => ['Заявката е отказана', 'Ако искате нов оглед, подайте нова заявка или ни се обадете.'],
];
/** Without an address the report waits for the office to ask for one (D23). */
const NO_EMAIL = 'Нужен ни е Ваш имейл, за да го изпратим. Обадете ни се или изчакайте обаждане от нас.';

/** Client-safe view of one request, or null for an unknown link. */
function trackRequest(string $token): ?array {
  if (!preg_match('/^[A-Za-z0-9_-]{43}$/D', $token)) return null;
  $r = db()->raw("SELECT q.number, q.status, q.created_at, q.gross_cents, c.email, k.name AS package_name, p.type, p.area_dm2, p.city, p.district, a.starts_at, a.ends_at
    FROM requests q JOIN clients c ON c.id = q.client_id JOIN properties p ON p.id = q.property_id LEFT JOIN packages k ON k.id = q.package_id LEFT JOIN appointments a ON a.request_id = q.id AND a.status = 'active'
    WHERE q.track_token_hash = ? LIMIT 1", [hash_token($token)])[0] ?? null;
  if (!$r) return null;
  [$title, $text] = TEXT[$r['status']];
  if ($r['status'] === 'approved' && !$r['email']) $text = NO_EMAIL;
  $stage = STAGE[$r['status']];
  return [
    'number' => $r['number'], 'title' => $title, 'text' => $text, 'stage' => $stage, 'submittedAt' => date_utc($r['created_at']),
    'property' => ['type' => $r['type'], 'areaDm2' => $r['area_dm2'], 'place' => implode(', ', array_filter([$r['city'], $r['district']]))],
    'packageName' => $r['package_name'], 'grossCents' => $r['gross_cents'],
    // A visit is shown only once the hour is confirmed.
    'visit' => $stage >= 2 && $r['starts_at'] ? ['startsAt' => date_utc($r['starts_at']), 'endsAt' => date_utc($r['ends_at'])] : null,
  ];
}
