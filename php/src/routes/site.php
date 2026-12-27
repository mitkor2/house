<?php
namespace HC;
use function HC\server\site\data\{publicPackages, siteSettings};

/** Search engines get the text of these pages without running a script. */
return [
  'GET /' => function () { require_once __DIR__ . '/../site/home.php'; $s = siteSettings(); return site\page('/', site\home(publicPackages(), $s), $s); },
  'GET /primeren-doklad' => fn() => site\page('/primeren-doklad', str_replace('href="/zayavi"', 'href="' . site\to('/zayavi') . '"', site\part('sample')['page'])),
  'GET /obshti-uslovia' => function () { require_once __DIR__ . '/../site/legal.php'; $s = siteSettings(); return site\page('/obshti-uslovia', site\terms($s), $s); },
  'GET /poveritelnost' => function () { require_once __DIR__ . '/../site/legal.php'; $s = siteSettings(); return site\page('/poveritelnost', site\privacy($s), $s); },
  // /r and /z are not listed: crawlers must be able to read their noindex header.
  'GET /robots.txt' => fn() => new Response("User-Agent: *\nAllow: /\n" . implode('', array_map(fn($p) => "Disallow: $p\n", ['/admin', '/engineer', '/review', '/home', '/login', '/api/'])) . "\nSitemap: " . site_link('/sitemap.xml') . "\n", 200, ['Content-Type' => 'text/plain; charset=utf-8']),
  // The legal drafts join once a lawyer has approved them.
  'GET /sitemap.xml' => fn() => new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n" . implode('', array_map(fn($p) => '<url><loc>' . site\e(site_link($p)) . "</loc></url>\n", ['/', '/zayavi', '/primeren-doklad'])) . "</urlset>\n", 200, ['Content-Type' => 'application/xml; charset=utf-8']),
];
