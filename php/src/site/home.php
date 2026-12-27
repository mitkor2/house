<?php
/** The home page: src/app/(site)/page.tsx. */
namespace HC\site;
use const HC\domain\labels\NOT_A_CERTIFICATE;
use function HC\domain\site\{formatDays, formatRate, fromPrice, internationalPhone, tierLabel};
use function HC\domain\units\formatEuro;

const CHECKED = [
  ['drop', 'Конструкция и влага', 'Видими пукнатини, деформации и следи от влага по стени, тавани и подове.'],
  ['plug', 'Инсталации', 'Видимите части на електричеството, водопровода, отоплението и вентилацията.'],
  ['window', 'Дограма и врати', 'Състояние, уплътнения и дали се отварят свободно.'],
  ['measure', 'Размери', 'Височини, широчини и парапети. Сравняваме ги с проекта, ако го имате.'],
];
const TRUST = [['clock', 'Доклад на следващия ден'], ['shield', 'Проверен от втори експерт'], ['tag', 'Крайна цена с ДДС'], ['lock', 'Докладът е само Ваш']];
const STEPS = [
  ['Заявявате', 'Попълвате кратка форма в четири стъпки.'],
  ['Обаждаме се', 'Уточняваме адреса, достъпа и точния час. Часът е запазен, когато го потвърдим.'],
  ['Инженер прави оглед', 'Проверява стая по стая, мери и снима.'],
  ['Втори експерт проверява', 'Докладът не излиза, преди друг човек да го прегледа.'],
  ['Получавате доклада', 'На следващия ден, с личен линк. Отваря се на телефон и се сваля като PDF.'],
];
const FAQ = [
  ['Докладът сертификат ли е?', NOT_A_CERTIFICATE . ' Ако видим нещо, което иска специалист, пишем какъв.'],
  ['Червена констатация значи ли да се откажа?', 'Не. Значи, че има сериозен проблем. Казваме какво да направите и какъв специалист да потърсите. Решението е Ваше.'],
  ['Какво не виждате?', 'Скритите инсталации и зоните зад мебелите. Не разглобяваме и не местим мебели. Каквото не е проверено, стои в доклада като непроверено, с причина.'],
  ['Кой получава доклада?', 'Само Вие. Брокер, агенция или кредитен консултант го виждат, ако Вие им го споделите.'],
  ['Имотът е извън София. Идвате ли?', 'Работим в София, Софийска област и близките региони. Ако сте по-далеч, подайте заявка и ще Ви кажем дали е възможно.'],
  ['Не знам кой пакет ми трябва.', 'Изберете „Не съм сигурен“ във формата. Ще Ви посъветваме по телефона.'],
  ['Плащам ли онлайн?', 'Не. Плащането уточняваме, когато се чуем.'],
];

function home(array $packages, array $site): string {
  ['phone' => $phone, 'hours' => $hours, 'vatRateBp' => $vat] = $site;
  $tel = e(internationalPhone($phone));
  $phone = e($phone);
  $sample = part('sample');
  ob_start(); ?>
<section class="bg-warm">
<div class="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-12 pt-10 sm:py-16 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
<div>
<h1 class="text-[2.125rem] leading-[1.1] sm:text-5xl lg:text-[3.5rem]">Технически оглед, преди да купите жилище</h1>
<p class="mt-5 max-w-xl text-lg">Инженер проверява апартамента или къщата и описва видимото състояние. Получавате писмен доклад: какво видяхме, какво да направите и до кога.</p>
<div class="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
<?= book(['class' => 'min-h-14 px-8 text-lg']) ?>
<a href="tel:<?= $phone ?>" class="inline-flex min-h-14 items-center justify-center gap-2 rounded-lg px-4 text-lg font-semibold text-navy underline underline-offset-4"><?= icon('phone') . $tel ?></a>
</div>
<ul class="mt-8 grid max-w-xl grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-6"><?php foreach (TRUST as [$i, $t]): ?><li class="flex items-center gap-2.5 font-semibold leading-snug text-navy"><?= icon($i) . $t ?></li><?php endforeach ?></ul>
</div>
<div class="relative lg:pb-10 lg:pl-28">
<img src="/brand/building.jpg" alt="" width="439" height="920" class="hidden h-[34rem] w-full rounded-2xl object-cover object-bottom lg:block">
<figure class="rounded-2xl border border-line bg-white p-5 shadow-lift sm:p-6 lg:absolute lg:bottom-0 lg:left-0 lg:w-[23rem]">
<figcaption><h2 class="text-lg">Примерен доклад</h2></figcaption>
<p class="mt-0.5 text-sm"><?= e($sample['property']) ?></p>
<div class="mt-4"><?= $sample['counts'] ?></div>
<?= $sample['finding'] ?>
<a class="-mb-2 inline-flex min-h-12 items-center gap-1 font-semibold text-navy underline-offset-4 hover:underline" href="<?= to('/primeren-doklad') ?>">Вижте целия пример<?= icon('next') ?></a>
</figure>
</div>
</div>
</section>

<section class="mx-auto max-w-6xl px-4 pt-16 sm:pt-20">
<h2 class="text-3xl sm:text-4xl">Какво проверяваме</h2>
<dl class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><?php foreach (CHECKED as [$i, $t, $d]): ?>
<div class="rounded-card border border-line bg-white p-5 shadow-card">
<dt class="text-lg font-bold text-navy"><span class="mb-4 flex size-12 items-center justify-center rounded-xl bg-warm-2 text-sand-dark"><?= icon($i) ?></span><?= $t ?></dt><dd class="mt-2"><?= $d ?></dd>
</div><?php endforeach ?>
</dl>
</section>

<section id="paketi" class="mx-auto max-w-6xl scroll-mt-28 px-4 pt-16 sm:pt-20">
<h2 class="text-3xl sm:text-4xl">Пакети и цени</h2>
<p class="mt-3 max-w-2xl">Цените са крайни, с <?= formatRate($vat) ?> ДДС. Цената в деня на заявката не се променя по-късно.</p>
<div class="mt-8 grid items-start gap-5 lg:grid-cols-3"><?php foreach ($packages as $p): $price = fromPrice($p['tiers']) ?>
<article class="relative flex h-full flex-col rounded-2xl border bg-white p-6 <?= $p['featured'] ? 'border-2 border-navy shadow-lift' : 'border-line shadow-card' ?>">
<div class="flex flex-wrap items-baseline justify-between gap-x-3"><h3 class="text-2xl"><?= e($p['name']) ?></h3><?php if ($p['featured']): ?><p class="absolute -top-3.5 left-6 rounded-full bg-navy px-3 py-0.5 text-sm font-semibold text-white">Основният ни пакет</p><?php endif ?></div>
<p class="mt-2 lg:min-h-[3.1rem]"><?= e($p['audience']) ?></p>
<p class="mt-5 text-3xl font-bold text-navy"><?= e($price ?? 'По запитване') ?><?php if ($price): ?><span class="text-base font-normal text-ink"> с ДДС</span><?php endif ?></p>
<p class="mt-1"><?= e($p['durationLabel']) ?></p>
<ul class="mt-5 space-y-2 border-t border-line pt-5"><?php foreach ($p['includes'] as $x): ?><li class="flex gap-2.5"><?= icon('check') . e($x) ?></li><?php endforeach ?></ul>
<div class="mt-auto pt-6"><?= book(['pack' => $p['level'], 'variant' => $p['featured'] ? 'primary' : 'secondary', 'class' => 'w-full', 'label' => "пакет $p[name]"]) ?></div>
</article><?php endforeach ?>
</div><?php foreach ($packages as $p): if (count($p['tiers']) < 2) continue ?>
<div class="mt-6 rounded-2xl border border-line bg-white p-5 shadow-card sm:p-6">
<h3 class="text-xl"><?= e($p['name']) ?>: цена според имота</h3>
<dl class="mt-3 grid sm:grid-cols-2 sm:gap-x-12"><?php foreach ($p['tiers'] as $t): ?><div class="flex justify-between gap-4 border-t border-line py-3"><dt><?= e(tierLabel($t)) ?></dt><dd class="whitespace-nowrap font-semibold text-navy"><?= e(formatEuro($t['grossCents'])) ?> с ДДС</dd></div><?php endforeach ?></dl>
</div><?php endforeach ?>
<p class="mt-8">Не сте сигурни кой е за Вас? <a class="font-semibold text-navy underline underline-offset-4" href="<?= to('/zayavi?paket=unsure') ?>">Ще Ви посъветваме.</a></p>
</section>

<section id="kak-protica" class="mt-16 scroll-mt-24 bg-warm py-16 sm:mt-20 sm:py-20">
<div class="mx-auto max-w-6xl px-4">
<h2 class="text-3xl sm:text-4xl">Как протича</h2>
<ol class="mt-8 lg:grid lg:grid-cols-5 lg:gap-6"><?php foreach (STEPS as $i => [$t, $d]): ?>
<li class="relative flex gap-4 pb-8 last:pb-0 lg:block lg:pb-0">
<?php if ($i < count(STEPS) - 1): ?><span aria-hidden="true" class="absolute bottom-0 left-[1.4375rem] top-12 w-0.5 bg-sand-light lg:bottom-auto lg:left-12 lg:right-[-1.5rem] lg:top-[1.4375rem] lg:h-0.5 lg:w-auto"></span><?php endif ?>
<span aria-hidden="true" class="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-navy text-lg font-bold text-white"><?= $i + 1 ?></span>
<div class="pt-2.5 lg:pt-0"><h3 class="text-lg lg:mt-4"><?= $t ?></h3><p class="mt-1"><?= $d ?></p></div>
</li><?php endforeach ?>
</ol>
</div>
</section>

<section id="vaprosi" class="mx-auto max-w-6xl scroll-mt-28 px-4 pt-16 sm:pt-20 lg:grid lg:grid-cols-[1fr_2fr] lg:gap-12">
<h2 class="text-3xl sm:text-4xl">Въпроси и отговори</h2>
<div class="mt-6 border-t border-line lg:mt-0"><?php foreach (FAQ as [$q, $a]): ?>
<details class="group border-b border-line">
<summary class="flex min-h-14 list-none items-center justify-between gap-4 py-3 text-lg font-semibold text-navy [&amp;::-webkit-details-marker]:hidden"><?= $q . icon('down') ?></summary>
<p class="max-w-2xl pb-5"><?= $a ?></p>
</details><?php endforeach ?>
</div>
</section>

<section id="kontakt" class="mx-auto max-w-6xl px-4 pt-16 sm:pt-20">
<div class="overflow-hidden rounded-2xl bg-navy text-white md:grid md:grid-cols-[1.2fr_1fr]">
<div class="px-5 py-10 sm:px-10 sm:py-14">
<h2 class="text-3xl !text-white sm:text-4xl">Да уговорим оглед</h2>
<p class="mt-3 max-w-xl">Подайте заявка по всяко време. По телефона сме на линия <?= e(formatDays($hours['days'])) ?>, от <?= e($hours['from']) ?> до <?= e($hours['to']) ?>.</p>
<div class="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
<?= book(['class' => 'min-h-14 !bg-white px-8 text-lg !text-navy hover:!bg-warm-2']) ?>
<a href="tel:<?= $phone ?>" class="inline-flex min-h-14 items-center justify-center gap-2 px-4 text-lg font-semibold underline underline-offset-4"><?= icon('phone') . $tel ?></a>
</div>
</div>
<img src="/brand/building.jpg" alt="" width="439" height="920" loading="lazy" class="h-56 w-full object-cover md:h-80">
</div>
</section>
<?php
  return ob_get_clean();
}
