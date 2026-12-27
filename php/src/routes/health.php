<?php
namespace HC;

return ['GET /api/health' => function (): Response {
  try { db()->raw('SELECT 1'); $ok = true; } catch (\Throwable) { $ok = false; }
  return Response::json(['ok' => $ok], $ok ? 200 : 503);
}];
