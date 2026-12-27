<?php
namespace HC;
use function HC\server\auth\session\requirePage;
use function HC\server\pages\partners\{partnerDetail, partnerList};

return [
  '/admin/partners' => fn() => ['auth/session.requirePage' => requirePage('admin'), 'pages/partners.partnerList' => partnerList()],
  /** /admin/partners/new creates, /admin/partners/<id> edits. */
  '/admin/partners/[id]' => function (array $p) {
    $user = requirePage('admin');
    $partner = $p['id'] === 'new' ? null : (partnerDetail($p['id']) ?? throw new PageNotFound);
    return ['auth/session.requirePage' => $user, 'pages/partners.partnerDetail' => $partner];
  },
];
