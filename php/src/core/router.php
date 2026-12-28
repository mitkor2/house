<?php
namespace HC;

use function HC\domain\hosts\otherHost;

/** Every file in src/$dir returns an array; together they are one table. */
function table(string $dir): array {
  static $t = [];
  return $t[$dir] ??= array_merge([], ...array_map(fn($f) => require $f, glob(dirname(__DIR__) . "/$dir/*.php") ?: []));
}
/** Finds "/admin/requests/[id]"; a pattern with fewer parameters wins. @return array{0:string,1:array}|null */
function match_route(array $patterns, string $path): ?array {
  usort($patterns, fn($a, $b) => substr_count($a, '[') <=> substr_count($b, '['));
  foreach ($patterns as $p) {
    $re = '#^' . preg_replace('/\\\\\[(\w+)\\\\\]/', '(?<$1>[^/]+)', preg_quote($p, '#')) . '$#Du';
    if (preg_match($re, $path, $m)) return [$p, array_filter($m, is_string(...), ARRAY_FILTER_USE_KEY)];
  }
  return null;
}
function security_headers(string $path): array {
  $h = ['X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'DENY', 'Referrer-Policy' => 'strict-origin-when-cross-origin', 'Permissions-Policy' => 'camera=(self), microphone=(), geolocation=()'];
  if (str_starts_with(cfg()['app_url'], 'https://')) $h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (str_starts_with($path, '/api/')) $h['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'";
  // Personal links must neither be indexed nor leak through Referer.
  if (preg_match('#^/[rz]/#', $path)) $h = ['X-Robots-Tag' => 'noindex, nofollow, noarchive', 'Referrer-Policy' => 'no-referrer', 'Cache-Control' => 'private, no-store'] + $h;
  return $h;
}
function csp(): string { return domain\csp\contentSecurityPolicy(['files' => domain\csp\storageOrigin(['STORAGE_DRIVER' => cfg()['storage_driver'], 'S3_ENDPOINT' => cfg()['s3_endpoint'], 'S3_REGION' => cfg()['s3_region']])]); }
function assets(): array { static $a; return $a ??= is_file($f = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/') . '/assets.php') ? require $f : ['js' => '', 'css' => '']; }
/** The page shell. The runtime (web/runtime) draws $payload with the same React screens the project already had. */
function shell(array $payload, int $status): Response {
  $json = str_replace(['<', "\u{2028}", "\u{2029}"], ['\u003c', '\u2028', '\u2029'], json_tagged($payload));
  $a = assets();
  // Pages of the public site that React draws still tell search engines what they are.
  $head = $status === 200 && ($m = site\PAGES[$payload['route'] ?? ''] ?? null) ? site\head($m) : '<title>House Check</title><meta name="robots" content="noindex">';
  // Only the staff install the platform; clients are never offered it.
  $app = isset(site\PAGES[$payload['route'] ?? '']) || preg_match('#^/[rz]/#', $payload['path'] ?? '') ? '' : '<link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="House Check">';
  $html = '<!DOCTYPE html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0B2239">'
    . $head . '<link rel="icon" href="/icons/icon-192.png">' . $app . '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">'
    . "<link rel=\"stylesheet\" href=\"{$a['css']}\"><script type=\"application/json\" id=\"hc-data\">$json</script><script type=\"module\" src=\"{$a['js']}\"></script></head>"
    . '<body><div id="root"></div><noscript>Включете JavaScript, за да видите страницата.</noscript></body></html>';
  return new Response($html, $status, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'private, no-store', 'Content-Security-Policy' => csp()]);
}

function dispatch(): Response {
  $r = req();
  $path = $r->path !== '/' ? rtrim($r->path, '/') : '/';
  // HEAD asks for the headers of a GET; the server leaves the body out.
  $method = $r->method === 'HEAD' ? 'GET' : $r->method;
  // An address with a line break or another control character is never one of ours, and must not reach a header.
  if (preg_match('/[\x00-\x1F\x7F]/', $path)) return Response::json(['ok' => false, 'error' => 'Не е намерено.', 'code' => 'not_found'], 404);
  // The JSON API answers on both addresses, like in Next.
  if ($method === 'GET' && !str_starts_with($path, '/api/') && ($to = otherHost($r->header('host'), $path, cfg()['app_url'], cfg()['site_url'] ?: null))) return Response::redirect($to . ($r->query ? '?' . http_build_query($r->query) : ''));
  if ($path === '/_action' && $r->method === 'POST') return run_action();
  $routes = table('routes');
  $mine = array_values(array_filter(array_keys($routes), fn($k) => str_starts_with($k, "$method ")));
  if ($hit = match_route(array_map(fn($k) => substr($k, strlen($method) + 1), $mine), $path)) return handle(fn() => $routes["$method $hit[0]"]($hit[1]));
  if ($method !== 'GET') return Response::json(['ok' => false, 'error' => 'Не е намерено.', 'code' => 'not_found'], 404);

  $pages = table('pages');
  $hit = match_route(array_keys($pages), $path);
  $status = 200;
  $payload = ['route' => $hit[0] ?? null, 'params' => obj($hit[1] ?? []), 'path' => $path, 'query' => obj($r->query), 'data' => new \stdClass];
  try {
    if (!$hit) throw new PageNotFound;
    $payload['data'] = obj($pages[$hit[0]]($hit[1], $r->query));
  } catch (Redirect $e) {
    if (!$r->header('x-hc-data')) return Response::redirect($e->to);
    $payload = ['redirect' => $e->to];
  } catch (\Throwable $e) {
    $status = $e instanceof PageNotFound ? 404 : ($e instanceof AppError ? $e->status : ($e instanceof Invalid ? 404 : 500));
    if ($status >= 500) log_error('page failed', $e);
    $payload['error'] = $status >= 500 ? 'error' : 'not_found';
    // The staff "not found" screens show the menu, so they still need to know who is looking.
    $payload['data'] = ['auth/session.currentUser' => preg_match('#^/(admin|engineer|review)#', $path) ? server\auth\session\currentUser() : null];
  }
  return $r->header('x-hc-data') ? new Response(json_tagged($payload), $status, ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'private, no-store']) : shell($payload, $status);
}
/** POST /_action {id, args}: what a Next server action call was. */
function run_action(): Response {
  return handle(function () {
    assert_same_origin();
    $in = json_untag(req()->json());
    $fn = is_string($in['id'] ?? null) ? table('actions')[$in['id']] ?? null : null;
    if (!$fn) throw new AppError(404, 'Не е намерено.', 'old_page'); // The page was loaded before an update.
    if (!is_list($in['args'] ?? null)) throw not_found();
    try { $out = ['value' => $fn(...$in['args'])]; } catch (Redirect $e) { $out = ['redirect' => $e->to]; } catch (PageNotFound) { throw not_found(); }
    // Arguments of the wrong kind are the caller's mistake; a TypeError deeper inside is ours.
    catch (\TypeError $e) { throw ($e->getTrace()[0]['file'] ?? '') === __FILE__ ? new AppError(400, 'Проверете въведените данни.', 'invalid') : $e; }
    return new Response(json_tagged($out + ['refresh' => Out::$refresh]), 200, ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store']);
  });
}
const COOKIE_OPTIONS = ['path' => '/', 'httponly' => true, 'samesite' => 'Lax'];
function send(Response $res): void {
  http_response_code($res->status);
  header_remove('X-Powered-By');
  foreach ($res->headers + security_headers(req()->path) as $k => $v) header("$k: $v");
  foreach (Out::$cookies as $name => [$value, $expires, $secure])
    setcookie($name, $value, ['expires' => $value === '' ? 1 : ($expires?->getTimestamp() ?? 0), 'secure' => $secure] + COOKIE_OPTIONS);
  is_callable($res->body) && !is_string($res->body) ? ($res->body)() : print($res->body);
}
