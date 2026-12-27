<?php
/**
 * The public site as plain HTML: no script is needed to read it. The same markup and classes as src/app/(site), the parts without data come from web/site-parts.mjs.
 * Change a text in both places; tests/php/public-site.test.ts compares them.
 */
namespace HC\site;
use HC\Response;
use function HC\{assets, csp, js_trim, req, site_link};
use function HC\domain\site\{formatDays, internationalPhone};
use function HC\server\site\data\siteSettings;

const TITLE = 'House Check: технически оглед преди покупка на жилище';
const DESCRIPTION = 'Независим технически оглед на апартамент или къща в София, Софийска област и близките региони. Писмен доклад с препоръки, проверен от втори експерт.';
/** Title, description and canonical address; `index` false keeps a page out of search engines. */
const PAGES = [
  '/' => ['title' => TITLE, 'path' => '/'],
  '/zayavi' => ['title' => 'Заяви оглед | House Check', 'description' => 'Заявете технически оглед на жилище. Ще Ви се обадим, за да уточним часа.', 'path' => '/zayavi'],
  '/primeren-doklad' => ['title' => 'Примерен доклад | House Check', 'description' => 'Така изглежда докладът след оглед: констатации, препоръки и какво не е проверено.', 'path' => '/primeren-doklad'],
  // Drafts until a lawyer has approved them.
  '/obshti-uslovia' => ['title' => 'Общи условия | House Check', 'index' => false],
  '/poveritelnost' => ['title' => 'Поверителност | House Check', 'index' => false],
];
const NAV = [['/#paketi', 'Пакети и цени', 'Цени'], ['/#kak-protica', 'Как протича', 'Как протича'], ['/primeren-doklad', 'Примерен доклад', 'Пример'], ['/#vaprosi', 'Въпроси', 'Въпроси']];

function e(mixed $s): string { return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function part(string $name): mixed {
  static $p;
  $p ??= is_file($f = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/') . '/site-parts.php') ? require $f : throw new \RuntimeException('site-parts.php is missing: run node web/build.mjs');
  return $p[$name];
}
function icon(string $name): string { return part('icons')[$name]; }
/** An address inside the site. Who referred the visitor (?ref=) goes along to the form, which remembers it. */
function to(string $path): string {
  $ref = req()->query['ref'] ?? null;
  $ref = is_string($ref) ? mb_substr(js_trim($ref), 0, 60) : '';
  if ($ref === '') return e($path);
  [$p, $hash] = explode('#', $path, 2) + [1 => null];
  return e($p . (str_contains($p, '?') ? '&' : '?') . 'ref=' . rawurlencode($ref) . ($hash === null ? '' : "#$hash"));
}
function book(array $o = []): string {
  $class = part('button')[$o['variant'] ?? 'primary'] . (isset($o['class']) ? " $o[class]" : '');
  return '<a class="' . e($class) . '" href="' . to(isset($o['pack']) ? "/zayavi?paket=$o[pack]" : '/zayavi') . '"' . (isset($o['label']) ? ' aria-label="' . e("Заяви оглед, $o[label]") . '"' : '') . '>Заяви оглед</a>';
}
/** What a page says about itself in <head>. */
function head(array $m): string {
  [$title, $about] = [e($m['title']), e($m['description'] ?? DESCRIPTION)];
  return "<title>$title</title><meta name=\"description\" content=\"$about\">"
    . (isset($m['path']) ? '<link rel="canonical" href="' . e(site_link($m['path'])) . '">' : '') . (($m['index'] ?? true) ? '' : '<meta name="robots" content="noindex">')
    . '<meta name="format-detection" content="telephone=no"><meta property="og:type" content="website"><meta property="og:locale" content="bg_BG"><meta property="og:site_name" content="House Check">'
    . '<meta property="og:title" content="' . e(TITLE) . '"><meta property="og:description" content="' . e(DESCRIPTION) . '"><meta property="og:image" content="' . e(site_link('/brand/logo.png')) . '">';
}
function page(string $route, string $main, ?array $site = null): Response {
  ['phone' => $phone, 'company' => $company, 'hours' => $hours] = $site ?? siteSettings();
  $tel = internationalPhone($phone);
  ob_start(); ?>
<!DOCTYPE html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0B2239">
<?= head(PAGES[$route]) ?><link rel="icon" href="/icons/icon-192.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><link rel="stylesheet" href="<?= e(assets()['css']) ?>"></head><body>
<div class="flex min-h-dvh flex-col bg-white">
<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Към съдържанието</a>
<header class="sticky top-0 z-30 border-b border-line bg-white">
<div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2 lg:py-3">
<a class="shrink-0" href="<?= to('/') ?>"><?= part('logo') ?></a>
<nav aria-label="Основно меню" class="hidden gap-7 lg:flex"><?php foreach (NAV as [$href, $label]): ?><a class="py-3 text-navy underline-offset-4 hover:underline" href="<?= to($href) ?>"><?= $label ?></a><?php endforeach ?></nav>
<div class="flex items-center gap-6">
<a href="tel:<?= e($phone) ?>" class="inline-flex min-h-12 items-center whitespace-nowrap font-semibold text-navy underline-offset-4 hover:underline"><?= e($tel) ?></a>
<div class="hidden md:block"><?= book() ?></div>
</div>
</div>
<nav aria-label="Раздели" class="mx-auto flex max-w-6xl justify-between px-4 text-sm lg:hidden"><?php foreach (NAV as [$href, , $short]): ?><a class="inline-flex min-h-12 items-center font-semibold text-navy underline-offset-4 hover:underline" href="<?= to($href) ?>"><?= $short ?></a><?php endforeach ?></nav>
</header>
<main id="main" class="flex-1"><?= $main ?></main>
<footer class="mt-16 bg-navy sm:mt-20 text-white print:hidden">
<?= part('ruler') ?>
<div class="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3">
<div class="space-y-4"><?= part('logoLight') ?><p class="max-w-xs text-sm">Независим технически оглед на жилище преди покупка.</p></div>
<div>
<p class="font-semibold">Контакт</p>
<a href="tel:<?= e($phone) ?>" class="inline-flex min-h-12 items-center text-lg font-semibold underline-offset-4 hover:underline"><?= e($tel) ?></a>
<?php if ($company['email']): ?><a href="mailto:<?= e($company['email']) ?>" class="flex min-h-12 items-center underline-offset-4 hover:underline"><?= e($company['email']) ?></a><?php endif ?>
<p class="text-sm first-letter:uppercase"><?= e(formatDays($hours['days'])) ?>, от <?= e($hours['from']) ?> до <?= e($hours['to']) ?></p>
</div>
<ul class="grid grid-cols-2 gap-x-6"><?php foreach ([...NAV, ['/poveritelnost', 'Поверителност'], ['/obshti-uslovia', 'Общи условия']] as [$href, $label]): ?><li><a class="inline-flex min-h-12 items-center underline-offset-4 hover:underline" href="<?= to($href) ?>"><?= $label ?></a></li><?php endforeach ?></ul>
</div>
</footer>
</div>
</body></html>
<?php
  return new Response(ltrim(ob_get_clean()), 200, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-cache', 'Content-Security-Policy' => csp()]);
}
