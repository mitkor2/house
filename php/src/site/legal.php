<?php
/** Общи условия and Поверителност: drafts for a lawyer, with the gaps marked. */
namespace HC\site;
use const HC\domain\labels\NOT_A_CERTIFICATE;
use function HC\domain\site\formatRate;

const FILL = 'за попълване';
function company_data(array $c): string {
  $rows = '';
  foreach (['Фирма' => 'name', 'ЕИК' => 'uic', 'Адрес' => 'address', 'Телефон' => 'phone', 'Имейл' => 'email'] as $k => $f)
    $rows .= "<div class=\"contents\"><dt>$k</dt><dd class=\"font-semibold text-navy\">" . ($c[$f] ? e($c[$f]) : '<mark class="bg-warm-2 px-2 text-navy">' . FILL . '</mark>') . '</dd></div>';
  return "<dl class=\"grid grid-cols-[auto_1fr] gap-x-6 gap-y-1\">$rows</dl>";
}
/** @param array<string,string> $sections heading => HTML */
function legal_page(string $title, array $sections): string {
  $out = '<div class="mx-auto max-w-3xl px-4 py-12"><h1 class="text-3xl sm:text-4xl">' . $title . '</h1><div class="mt-5">' . part('draft') . '</div>';
  $n = 0;
  foreach ($sections as $h => $body) $out .= '<section class="mt-10 space-y-3 [&amp;_ul]:list-disc [&amp;_ul]:space-y-1 [&amp;_ul]:pl-6"><h2 class="text-xl">' . ++$n . ". $h</h2>$body</section>";
  return "$out</div>";
}
function terms(array $site): string {
  return legal_page('Общи условия', [
    'Кои сме ние' => company_data($site['company']),
    'Каква е услугата' => '<p>Правим технически оглед на жилище и описваме видимото състояние на достъпните части в писмен доклад.</p><p>' . NOT_A_CERTIFICATE . '</p>',
    'Заявка и час' => '<p>Заявката не запазва час. Часът е запазен, когато го потвърдим по телефона и с имейл или SMS.</p>',
    'Цена' => '<p>Цените на сайта са крайни и включват ' . formatRate($site['vatRateBp']) . ' ДДС. За пакет „По запитване“ казваме цената преди огледа. Цената към деня на заявката не се променя. Начин и срок на плащане: ' . FILL . '.</p>',
    'Достъп до имота' => '<p>Клиентът осигурява достъп и съгласие на собственика за огледа. Каквото не е достъпно, се описва като непроверено.</p>',
    'Доклад' => '<p>Докладът се преглежда и одобрява преди издаване и обикновено е готов на следващия ден. Изпращаме го само на клиента, с личен линк.</p>',
    'Отказ и преместване' => '<p>Условия: ' . FILL . '.</p>',
    'Отговорност и спорове' => '<p>Условия: ' . FILL . '.</p>',
  ]);
}
function privacy(array $site): string {
  return legal_page('Поверителност', [
    'Кой обработва данните' => company_data($site['company']),
    'Какви данни събираме' => '<ul><li>име и телефон, а след разговора и имейл</li><li>данни за имота: вид, адрес, площ, етаж</li><li>бележката Ви</li><li>при оглед: отговори, измервания и снимки от имота</li></ul>',
    'Защо са ни нужни' => '<p>За да Ви се обадим, да уговорим и направим огледа и да Ви изпратим доклада. Не ги използваме за реклама.</p>',
    'Кой има достъп' => '<p>Нашият екип: инженерът на огледа и админът, който проверява доклада. Доставчиците на имейл, SMS и хостинг: ' . FILL . '.</p><p>Докладът е Ваш. Брокер, агенция или кредитен консултант го виждат само ако Вие го споделите.</p>',
    'Колко време ги пазим' => '<p>' . ($site['retentionMonths'] ? "До $site[retentionMonths] месеца след приключване на заявката." : 'Срок: ' . FILL . '.') . '</p>',
    'Вашите права' => '<p>Може да поискате достъп, поправка, копие или изтриване на данните си и да оттеглите съгласието си. Може да подадете жалба до Комисията за защита на личните данни.</p>',
    'Бисквитки' => '<p>Сайтът не ползва бисквитки за статистика или реклама. Бисквитка за вход получава само екипът ни.</p>',
  ]);
}
