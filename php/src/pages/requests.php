<?php
namespace HC;
use function HC\domain\request_filters\{pageNumber, parseFilters, pick};
use function HC\domain\time\{sofiaDay, sofiaToday};
use function HC\server\auth\session\requirePage;
use function HC\server\pages\clients\{clientDetail, clientList};
use function HC\server\pages\{requests\requestFilterLists, schedule_picker\pickerData, track\trackPage};
use function HC\server\requests\list\{boardRequests, listRequests, recentRequestIds};
use function HC\server\requests\{detail\loadRequest, today\loadToday};
use function HC\server\scheduling\calendar\calendar;
use function HC\server\settings\getSetting;
use function HC\server\site\data\{publicPackages, siteSettings};
use function HC\server\stats\{moneyStats, stats};

return [
  '/admin' => fn() => ['auth/session.requirePage' => requirePage('admin'), 'requests/today.loadToday' => loadToday(), 'requests/list.recentRequestIds' => recentRequestIds()],
  '/admin/requests' => function (array $p, array $query) {
    $user = requirePage('admin');
    $f = parseFilters($query);
    return ['auth/session.requirePage' => $user, 'pages/requests.requestFilterLists' => requestFilterLists(), 'requests/list.recentRequestIds' => recentRequestIds()]
      + ($f['view'] === 'board' ? ['requests/list.boardRequests' => boardRequests($f)] : ['requests/list.listRequests' => listRequests($f)]);
  },
  '/admin/requests/[id]' => function (array $p) {
    $user = requirePage('admin');
    $r = loadRequest($p['id']) ?? throw new PageNotFound;
    return ['auth/session.requirePage' => $user, 'requests/detail.loadRequest' => $r, 'pages/schedule-picker.pickerData' => pickerData($r['id'])];
  },
  '/admin/schedule' => function (array $p, array $query) {
    $user = requirePage('admin');
    $day = new \DateTimeImmutable(($asked = pick($query, 'date', V::date())) && $asked > '2000' && $asked < '2100' ? $asked : sofiaToday(), utc());
    $week = pick($query, 'view', V::enum(['day', 'week'])) !== 'day';
    $first = $week ? $day->modify('monday this week') : $day;
    $last = $week ? $first->modify('+6 days') : $day;
    return ['auth/session.requirePage' => $user, 'settings.getSetting' => getSetting('workingHours'),
      'scheduling/calendar.calendar' => calendar(sofiaDay($first->format('Y-m-d'))['start'], sofiaDay($last->format('Y-m-d'))['end'], pick($query, 'engineer', V::uuid()))];
  },
  '/admin/clients' => function (array $p, array $query) {
    $user = requirePage('admin');
    return ['auth/session.requirePage' => $user, 'pages/clients.clientList' => clientList([
      'q' => pick($query, 'q', V::str()->trim()->max(100)) ?? '', 'page' => pageNumber($query, 10_000), 'erased' => pick($query, 'erased', V::literal('1')) !== null,
    ])];
  },
  '/admin/clients/[id]' => fn(array $p) => ['auth/session.requirePage' => requirePage('admin'), 'pages/clients.clientDetail' => clientDetail($p['id']) ?? throw new PageNotFound],
  '/admin/stats' => function (array $p, array $query) {
    $user = requirePage('admin');
    $today = sofiaToday();
    [$from, $to] = [pick($query, 'from', V::date()) ?? substr($today, 0, 8) . '01', pick($query, 'to', V::date()) ?? $today];
    if ($from > $to) [$from, $to] = [$to, $from];
    [$start, $end] = [sofiaDay($from)['start'], sofiaDay($to)['end']];
    return ['auth/session.requirePage' => $user, 'stats.stats' => stats($start, $end), 'stats.moneyStats' => moneyStats($start, $end, $user)];
  },
  '/z/[token]' => function (array $p) {
    $t = trackPage($p['token']);
    return $t['limited'] || $t['view'] ? ['pages/track.trackPage' => $t] : throw new PageNotFound;
  },
  '/zayavi' => fn() => ['site/data.publicPackages' => publicPackages(), 'site/data.siteSettings' => siteSettings(), 'settings.getSetting' => getSetting('regions')],
];
