<?php
namespace HC;
use function HC\server\audit\audit;
use function HC\server\auth\session\requireUser;
use function HC\server\maintenance\exportClient;
use function HC\server\requests\list\recentRequestIds;

return [
  /** Polled by the admin screens to announce new requests. */
  'GET /api/admin/requests/recent' => function () {
    requireUser('admin');
    return Response::json(['ids' => recentRequestIds()], 200, ['Cache-Control' => 'private, no-store']);
  },
  'GET /admin/clients/[id]/export' => function (array $p) {
    $user = requireUser('admin');
    [$ok, $id] = V::safe(V::uuid(), $p['id']);
    if (!$ok) throw not_found();
    $data = json_encode(walk_dates(exportClient($id), fn($d) => iso($d)), JSON_FLAGS | JSON_PRETTY_PRINT);
    audit($user['id'], 'privacy.exported', 'client', $id);
    return new Response($data, 200, ['Content-Type' => 'application/json; charset=utf-8', 'Content-Disposition' => 'attachment; filename="housecheck-client-' . substr($id, 0, 8) . '.json"', 'Cache-Control' => 'private, no-store']);
  },
];
