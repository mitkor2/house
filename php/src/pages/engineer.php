<?php
namespace HC;
use function HC\server\auth\session\requirePage;
use function HC\server\findings\access\ownInspection;
use function HC\server\findings\view\{loadInspectionView, loadTemplates};
use function HC\server\inspections\submit\missingAnswers;
use function HC\server\inspections\visits\{myVisits, ownsInspection};
use function HC\server\pages\findings\refreshFindings;
use const HC\domain\workflow\ENGINEER_EDITS;

$isId = fn(string $id) => V::safe(V::uuid(), $id)[0];
return [
  '/engineer' => function () {
    $user = requirePage('engineer');
    return ['auth/session.requirePage' => $user, 'inspections/visits.myVisits' => myVisits($user['id'])];
  },
  /** Thin on purpose: checks access and hands over to the device, so the saved page works offline. */
  '/engineer/inspections/[id]' => function (array $p) use ($isId) {
    $user = requirePage('engineer');
    if (!$isId($p['id']) || !ownsInspection($user['id'], $p['id'])) throw new PageNotFound;
    return ['auth/session.requirePage' => $user, 'inspections/visits.ownsInspection' => true];
  },
  '/engineer/inspections/[id]/findings' => function (array $p) use ($isId) {
    $user = requirePage('engineer');
    $id = strtolower($p['id']);
    if (!$isId($id)) throw new PageNotFound;
    $own = ownInspection($user, $id);
    $edits = in_array($own['request']['status'], ENGINEER_EDITS, true) && $own['setupConfirmedAt'];
    if ($edits) refreshFindings($user, $id);
    $view = loadInspectionView($id);
    // Only what the page draws: everything here can be read in the source of the page.
    $view = array_intersect_key($view, array_flip(['number', 'status', 'returnNote', 'findings', 'photos', 'plan'])) + [
      'property' => array_intersect_key($view['property'], array_flip(['city', 'district', 'address'])),
      'scopes' => array_map(fn($s) => ['scope' => $s['scope'], 'title' => $s['title']], $view['scopes']),
    ];
    return [
      'auth/session.requirePage' => $user, 'findings/access.ownInspection' => ['setupConfirmedAt' => $own['setupConfirmedAt'], 'request' => ['status' => $own['request']['status']]], 'pages/findings.refreshFindings' => null,
      'findings/view.loadInspectionView' => $view, 'findings/view.loadTemplates' => loadTemplates(), 'inspections/submit.missingAnswers' => $edits ? missingAnswers($id) : [],
    ];
  },
];
