<?php
namespace HC\server\report\html;
use function HC\domain\report\view\{byRoom, companyRows, facts, firstSteps, inventoryRow, isShort, noteRows, notCheckedGroups, orToFill, problemWord, reportLabel, reportSubtitle, roomRows, severityWord, surface};
use const HC\domain\labels\SEVERITY_MEANING;
use const HC\domain\report\view\{DRAFT_NOTE, GREEN_MEANING, INVENTORY_HEAD, NO_FINDINGS, NO_RECOMMENDATION, NOTES_INTRO, reportTitle};

/**
 * The report for mPDF: the same sections, order and texts as src/server/report/html.ts, laid out with tables because mPDF has no flex or grid.
 * Pictures are referred to as var:<photo id>; pdf.php hands them over. Everything typed by a person goes through e().
 */
const WIDTH = 174;
const LEVELS = ['red', 'yellow', 'green'];
const CSS = '
body{font-family:manrope;font-size:10pt;line-height:1.45;color:#3B4A5A}
h1,h2,h3{font-family:manropebold;font-weight:normal;color:#0B2239;line-height:1.25;margin:0}
h1{font-size:23pt}h2{font-size:14.5pt;margin:8mm 0 3mm}h3{font-size:11pt;margin:5mm 0 1.5mm}
p{margin:0 0 2mm}b{color:#0B2239}.sub{color:#80592F;font-size:11.5pt;margin:1.5mm 0 5mm}
table{width:100%;border-collapse:collapse;overflow:wrap}
td,th{text-align:left;vertical-align:top;border-bottom:0.25mm solid #DCD5CC;padding:1.8mm 2mm;line-height:1.4}
thead th{color:#0B2239;font-size:9pt;border-bottom:0.4mm solid #0B2239}
.kv th{width:46mm;color:#0B2239}.top td,.top th{border-top:0.25mm solid #DCD5CC}
.small td,.small th{font-size:9pt;padding:1.4mm 1.6mm}
.tiles td{width:33.33%;text-align:center;border:0;padding:3mm;font-weight:bold}.num{font-family:manropebold;font-weight:normal;font-size:20pt;line-height:1.2}
.red{background-color:#A83232;color:#FFFFFF}.yellow{background-color:#E0AE35;color:#0B2239}.green{background-color:#3F7D5B;color:#FFFFFF}
td.word{text-align:center;vertical-align:middle;font-weight:bold;font-size:8.5pt;border-bottom:0.5mm solid #FFFFFF}
.finding{margin:0 0 3mm}.finding td{border:0;padding:0}.f{border-top:0.25mm solid #DCD5CC;height:0.5mm}
.finding td.pic{width:60.5mm;padding-top:1.6mm}.finding td.txt{padding:3mm 4mm 0 0}.finding td.band{width:22mm;text-align:center;font-weight:bold;font-size:9.5pt;padding-top:3mm;border-top:3mm solid #FFFFFF}
.title{font-family:manropebold;font-size:11pt;color:#0B2239;line-height:1.25}.where{color:#80592F;font-size:9pt}
.cap{font-size:8pt;line-height:1.35}.finding td.more{width:33.33%;padding:3mm 3mm 0 0;font-size:8pt;line-height:1.35}
.s{font-size:3.5pt;line-height:1.2}.plan{text-align:center;margin-bottom:3mm}.plan img{border:0.25mm solid #DCD5CC}
.dl td{font-size:9pt;padding:1.2mm 2mm 1.2mm 0}.dl td.k{color:#0B2239;font-weight:bold;width:38mm}.dl td.v{width:45mm}.dl td.gap{width:8mm;border:0;padding:0}
ul{margin:3mm 0 0 0;padding-left:4.5mm}li{margin:0 0 1mm}
.sign td{border:0;padding:0}.sign td.line{height:13mm;border-bottom:0.25mm solid #3B4A5A}.sign td.who{padding-top:1.5mm}
.foot td{border:0;padding:0;font-size:8pt;color:#3B4A5A;width:33.33%}
';

/** Signs outside the brand font are drawn with DejaVu; emoji and combining variants have no place in a report. */
const FOREIGN = '/[^\x{9}\x{A}\x{D}\x{20}-\x{7E}\x{A0}-\x{113}\x{116}-\x{12B}\x{12E}-\x{131}\x{139}-\x{13E}\x{141}-\x{148}\x{14C}\x{14D}\x{150}-\x{17E}\x{384}-\x{38A}\x{38E}-\x{3A1}\x{3A3}-\x{3CE}\x{400}-\x{45F}\x{2011}\x{2013}\x{2014}\x{2018}-\x{201A}\x{201C}-\x{2022}\x{2026}\x{2030}\x{2039}\x{203A}\x{2070}\x{2074}-\x{2079}\x{2080}-\x{2089}\x{20AC}\x{2116}\x{2122}\x{2190}-\x{2193}\x{2205}\x{2211}\x{2212}\x{221A}\x{221E}\x{2248}\x{2260}\x{2264}\x{2265}]+/u';
/** Escaped text; line breaks stay. `{` could start one of mPDF's own placeholders. */
function e(string|int $s): string {
  $s = htmlspecialchars(preg_replace('/[\x{10000}-\x{10FFFF}\x{FE00}-\x{FE0F}\x{200B}-\x{200F}\x{2060}\x{FEFF}]/u', '', (string) $s), ENT_QUOTES | ENT_SUBSTITUTE);
  return nl2br(str_replace('{', '&#123;<span></span>', preg_replace(FOREIGN, '<span style="font-family:dejavusanscondensed">$0</span>', $s)), false);
}
/** For inside an attribute: no tags. */
function attr(string $s): string { return htmlspecialchars(preg_replace('/[\x{10000}-\x{10FFFF}\s]+/u', ' ', $s), ENT_QUOTES | ENT_SUBSTITUTE); }
/** Millimetres that fit a box without cropping: a defect at the edge must stay visible. */
function fit(array $p, float $maxW, float $maxH): array {
  $k = min($maxW / $p['width'], $maxH / $p['height']);
  return [round($p['width'] * $k, 1), round($p['height'] * $k, 1)];
}
function image(array $photos, string $id, float $maxW, float $maxH, string $alt, ?string $var = null): string {
  $img = $photos[$id] ?? throw new \RuntimeException("photo $id was not loaded");
  [$w, $h] = fit($img, $maxW, $maxH);
  return '<img src="var:' . attr($var ?? $id) . '" alt="' . attr($alt) . "\" style=\"width:{$w}mm;height:{$h}mm\">";
}
function figure(array $photos, array $p, float $maxW, float $maxH, string $alt): string {
  return image($photos, $p['id'], $maxW, $maxH, $p['caption'] ?? $alt) . ($p['caption'] !== null ? '<div style="font-size:2pt;line-height:1">&nbsp;</div><div class="cap">' . e($p['caption']) . '</div>' : '');
}
function kv(array $rows, string $cls = ''): string {
  $out = '';
  foreach ($rows as $i => [$k, $v]) $out .= ($i ? '<tr>' : '<tr class="top">') . '<th>' . e($k) . '</th><td>' . e($v) . '</td></tr>';
  return "<table class=\"kv $cls\">$out</table>";
}
/** mPDF never splits a row, so a very long cell goes on in the next row. */
const LONG = 900;
/** @param list<string> $items @return list<string> */
function pieces(array $items, string $glue = '; '): array {
  $out = [];
  foreach ($items as $x) {
    foreach (chunks($x) as $part) {
      $last = array_key_last($out);
      if ($last !== null && mb_strlen($out[$last]) + mb_strlen($part) < LONG - 4) $out[$last] .= $glue . $part;
      else $out[] = $part;
    }
  }
  foreach ($out as $i => $s) if ($i < count($out) - 1) $out[$i] = $s . rtrim($glue);
  return $out ?: [''];
}
/** Splits one long text at a space. */
function chunks(string $s): array {
  if (mb_strlen($s) <= LONG) return [$s];
  preg_match_all('/.{1,' . LONG . '}(?=\s|$)|.{1,' . LONG . '}/su', $s, $m);
  return array_map(trim(...), $m[0]);
}
/** @return array{0:string,1:string} the table with $before above it, and its beginning up to the first row. In a cell a string is text, ['html' => …] is ready, ['level' => 'red'] is a coloured cell with its word. */
function grid(string $before, array $head, array $rows, array $widths): array {
  $cell = fn($c, $i) => is_string($c) ? "<td style=\"width:{$widths[$i]}%\">" . e($c) . '</td>' : (isset($c['level']) ? "<td class=\"word {$c['level']}\" style=\"width:{$widths[$i]}%\">" . e(severityWord($c['level'])) . '</td>' : "<td style=\"width:{$widths[$i]}%\">{$c['html']}</td>");
  $out = "$before<table class=\"small\"><thead><tr>";
  foreach ($head as $i => $h) $out .= "<th style=\"width:{$widths[$i]}%\">" . e($h) . '</th>';
  $out .= '</tr></thead><tbody>';
  $start = null;
  foreach ($rows as $r) {
    $parts = array_map(fn($c) => is_string($c) ? chunks($c) : [$c], $r);
    for ($n = 0; $n < max(array_map(count(...), $parts)); $n++) $out .= '<tr>' . implode('', array_map($cell, array_map(fn($p) => $p[$n] ?? '', $parts), array_keys($parts))) . '</tr>';
    $start ??= "$out</tbody></table>";
  }
  return ["$out</tbody></table>", $start ?? $before];
}
/** Paragraph margins do not work inside mPDF's cells. */
const SPACE = '<div class="s">&nbsp;</div>';
function finding(array $f, array $photos, string $before): array {
  $line = fn(string $label, ?string $v) => $v !== null && $v !== '' ? ['<b>' . e($label) . ':</b> ' . e($v)] : [];
  $text = [e($f['observed']), ...$line('Измерено', $f['measurement']), ...$line('Норма', $f['norm']), '<b>Препоръка:</b> ' . e($f['recommendation'] ?: NO_RECOMMENDATION), ...$line('Специалист', $f['specialist'])];
  // A cell cannot be split between pages: a very long text goes under the head.
  $long = mb_strlen($f['observed'] . $f['recommendation']) > 1600;
  $rest = $f['photos'];
  $first = array_shift($rest);
  $row = '';
  foreach (array_chunk($rest, 3) as $three) {
    $row .= '<table><tr>';
    for ($i = 0; $i < 3; $i++) $row .= '<td class="more">' . (isset($three[$i]) ? figure($photos, ['caption' => "Към {$f['number']}. " . ($three[$i]['caption'] ?? $f['title'])] + $three[$i], 55, 60, $f['title']) : '') . '</td>';
    $row .= '</tr></table>';
  }
  $title = '<div class="title">' . e("{$f['number']}. {$f['title']}") . '</div>';
  $head = '<div class="f"></div><table><tr>' . ($first ? '<td class="pic">' . figure($photos, $first, 56, 62, $f['title']) . '</td>' : '')
    . "<td class=\"txt\">$title<div class=\"where\">" . e($f['room']) . '</div>' . ($long ? '' : SPACE . implode(SPACE, array_map(fn($t) => "<div>$t</div>", $text))) . "</td><td class=\"band {$f['severity']}\">" . e(severityWord($f['severity'])) . '</td></tr></table>';
  $mark = '<bookmark content="' . attr("{$f['number']}. {$f['title']}") . '" level="1" />';
  $html = "$before<div class=\"finding\">$mark$head" . ($long ? '<div style="margin-top:2mm">' . implode('', array_map(fn($t) => "<p>$t</p>", $text)) . '</div>' : '') . "$row</div>";
  return [$html, $long || count($rest) > 6 ? "$before<div class=\"finding\">$mark$head</div>" : $html];
}
/** One room of the full report: short values two in a row, long ones over the whole width. */
function room(array $r, string $before): array {
  $out = ''; $half = null;
  $cells = fn(array $x) => '<td class="k">' . e($x[0]) . '</td><td class="v">' . e($x[1]) . '</td>';
  $flush = function () use (&$out, &$half, $cells) { if ($half) $out .= '<tr>' . $cells($half) . '<td class="gap"></td><td class="gap"></td><td class="gap"></td></tr>'; $half = null; };
  $rows = roomRows($r);
  foreach ($rows as $x) {
    if (mb_strlen($x[1]) > 24) {
      $flush();
      foreach (chunks($x[1]) as $i => $part) $out .= '<tr><td class="k">' . ($i ? '' : e($x[0])) . '</td><td colspan="4">' . e($part) . '</td></tr>';
    } elseif ($half) { $out .= '<tr>' . $cells($half) . '<td class="gap"></td>' . $cells($x) . '</tr>'; $half = null; }
    else $half = $x;
  }
  $flush();
  $conclusion = isset($r['conclusion']) ? '<p style="margin-top:2mm"><b>Извод:</b> ' . e($r['conclusion']) . '</p>' : '';
  $body = $before . '<h3>' . e($r['name']) . '</h3>' . ($rows ? "<table class=\"dl\"><tbody>$out</tbody></table>" : '') . $conclusion;
  return count($rows) <= 30 && mb_strlen($r['conclusion'] ?? '') < 800 ? [$body, $body] : [$body, "$before<h3>&nbsp;</h3><table class=\"dl\"><tr><td>&nbsp;<br>&nbsp;<br>&nbsp;</td></tr></table>"];
}
/** A ruler drawn with lines: a tick every 2 mm, a longer one every 10 mm. */
function ruler(): string {
  $d = 'M0 0.5H1740';
  for ($x = 0; $x <= 1740; $x += 20) $d .= "M$x 0V" . ($x % 100 ? 15 : 30);
  return '<img alt="" style="width:' . WIDTH . 'mm;height:3.2mm" src="data:image/svg+xml;base64,' . base64_encode("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1740\" height=\"32\" viewBox=\"0 0 1740 32\"><path d=\"$d\" stroke=\"#A97C50\" stroke-width=\"2.5\" fill=\"none\"/></svg>") . '">';
}
function footer(array $s, bool $draft = false): string { return '<table class="foot"><tr><td>Доклад № ' . e(reportLabel($s)) . ($draft ? '<br>' . DRAFT_NOTE : '') . '</td><td style="text-align:center">housecheck.bg</td><td style="text-align:right">страница {PAGENO} от {nb}</td></tr></table>'; }

/**
 * Parts written one after another, so memory stays low. The second string of a part is what must not be torn apart by the end of a page:
 * the whole part, or its beginning when it may be long; pdf.php measures it.
 * @param array<string,array{width:int,height:int}> $photos by id
 * @return list<array{0:string,1:string}>
 */
function reportParts(array $s, array $photos): array {
  $h2 = fn(string $t) => "<h2>$t</h2>";
  $whole = fn(string $html) => [$html, $html];
  $out = [];
  $out[] = $whole('<img src="var:logo" alt="House Check" style="height:17mm"><h1 style="margin-top:8mm">' . reportTitle . '</h1><p class="sub">' . e(reportSubtitle($s)) . '</p>' . ruler() . '<div style="height:3mm"></div>' . kv(facts($s)));

  $tiles = implode('', array_map(fn($k) => "<td class=\"$k\"><span class=\"num\">{$s['counts'][$k]}</span><br>" . e(severityWord($k)) . '</td>', LEVELS));
  $out[] = $whole($h2('Накратко') . "<table class=\"tiles\"><tr>$tiles</tr></table><div style=\"height:4mm\"></div>"
    . ($s['findings'] ? '' : '<p>' . NO_FINDINGS . '</p>') . ($s['summary'] !== '' ? '<p>' . e($s['summary']) . '</p>' : ''));

  if ($steps = firstSteps($s)) {
    $html = $h2('Какво да направите първо') . '<table class="kv">';
    $start = null;
    foreach ($steps as $g) foreach ($g['findings'] as $i => $f) {
      // One row for every recommendation, so a long group can continue on the next page.
      $text = chunks($f['recommendation']);
      foreach ($text as $n => $part) {
        $open = $n === count($text) - 1 && $i === count($g['findings']) - 1 ? '' : ' style="border-bottom:0"';
        $html .= ($start ? '<tr>' : '<tr class="top">') . "<th$open>" . ($i || $n ? '' : e($g['due'])) . "</th><td$open>" . ($n ? '' : '<b>' . e("{$f['number']}. {$f['title']}") . '</b> (' . e($f['room']) . '). ') . e($part) . '</td></tr>';
        $start ??= "$html</table>";
      }
    }
    $out[] = ["$html</table>", $start];
  }
  if ($s['findings']) {
    $rows = [];
    foreach (byRoom($s['findings']) as $g) foreach ($g['rows'] as $i => $f) $rows[] = [$i ? '' : $g['room'], "{$f['number']}. {$f['title']}", ['level' => $f['severity']]];
    $where = $h2('Къде са констатациите');
    if ($s['plan']) { $out[] = $whole("$where<div class=\"plan\">" . image($photos, $s['plan']['photo']['id'], 173, 150, 'Чертеж на жилището', 'plan') . '</div>'); $where = ''; }
    $out[] = grid($where, ['Помещение', 'Констатация', 'Ниво'], $rows, [28, 58, 14]);
    foreach ($s['findings'] as $i => $f) $out[] = finding($f, $photos, $i ? '' : $h2('Констатации и препоръки'));
  }
  if ($s['notes']) $out[] = grid($h2('За сведение') . '<p>' . NOTES_INTRO . '</p>', ['Помещение', 'Отбелязано'], noteRows($s), [27, 73]);
  if ($s['rooms'] && isShort($s)) {
    $rows = array_values(array_filter($s['rooms'], fn($r) => $r['dimensions'] || $r['surfaces']));
    $out[] = grid($h2('По помещения'), ['Помещение', 'Размери', 'Площ', 'Стени', 'Таван', 'Под'], array_map(fn($r) => [$r['name'], $r['dimensions'] ?? '–', $r['area'] ?? '–', surface($r, 'Стени'), surface($r, 'Таван'), surface($r, 'Под')], $rows), [16, 19, 11, 18, 18, 18]);
  } else foreach ($s['rooms'] as $i => $r) $out[] = room($r, $i ? '' : $h2('По помещения'));
  if ($s['measurements']) $out[] = grid($h2('Измервания с уред'), ['Помещение', 'Уред', 'Място', 'Показание', 'Показва проблем', 'Снимка'],
    array_map(fn($m) => [$m['room'], $m['device'] ?: '–', $m['place'] ?: '–', $m['value'] ?: '–', problemWord($m['problem']), $m['photo'] ? ['html' => image($photos, $m['photo']['id'], 30, 32, $m['photo']['caption'] ?? $m['place'])] : '–'], $s['measurements']), [18, 16, 18, 14, 14, 20]);
  if ($s['inventory']) $out[] = grid($h2('Опис на мебели и уреди'), INVENTORY_HEAD, array_map(inventoryRow(...), $s['inventory']), [14, 17, 7, 14, 17, 13, 18]);
  if ($s['ok']) {
    $rows = [];
    foreach ($s['ok'] as $o) foreach (pieces($o['items']) as $i => $part) $rows[] = [$i ? '' : $o['room'], $part];
    $out[] = grid($h2('Какво е наред'), ['Помещение', 'Проверено и отбелязано като добро'], $rows, [23, 77]);
  }
  if ($s['notChecked'] || $s['outOfScope']) {
    $title = $h2('Какво не е проверено и защо');
    $rows = [];
    foreach (notCheckedGroups($s) as $g) foreach ($g['reasons'] as $i => $r) foreach (pieces($r['items']) as $n => $part) $rows[] = [$i || $n ? '' : $g['room'], $part, $n ? '' : $r['reason']];
    if ($rows) { $out[] = grid($title, ['Помещение', 'Непроверено', 'Причина'], $rows, [23, 50, 27]); $title = ''; }
    foreach ($s['outOfScope'] as $i => $t) $out[] = $whole(($i ? '' : $title) . '<ul' . ($i ? ' style="margin-top:0"' : '') . '><li>' . e($t) . '</li></ul>');
  }
  $levels = implode('', array_map(fn($k) => "<tr><td class=\"word $k\" style=\"width:24mm\">" . e(severityWord($k)) . '</td><td>' . e(SEVERITY_MEANING[$k] . ($k === 'green' ? ' ' . GREEN_MEANING : '')) . '</td></tr>', LEVELS));
  $out[] = $whole($h2('Какво означават нивата') . "<table>$levels</table>");
  $out[] = $whole($h2('Обхват на доклада') . ($s['texts']['scope'] !== '' ? '<p>' . e($s['texts']['scope']) . '</p>' : '') . '<p><b>' . e($s['texts']['disclaimer']) . '</b></p>');
  $who = fn(string $name, string $role) => '<td class="who" style="width:47%"><b>' . e(orToFill($name)) . "</b><br>$role</td>";
  $out[] = $whole($h2('Подпис') . '<table class="sign"><tr><td class="line" style="width:47%">&nbsp;</td><td style="width:6%"></td><td class="line" style="width:47%">&nbsp;</td></tr><tr>'
    . $who($s['engineerName'], 'Извършил огледа, инженер') . '<td></td>' . $who($s['reviewerName'], 'Одобрил доклада') . '</tr></table><h3>Данни на фирмата</h3>' . kv(companyRows($s), 'small'));
  return $out;
}
/** The body as one text; only the tests read it. */
function reportHtml(array $s, array $photos): string { return implode("\n", array_column(reportParts($s, $photos), 0)); }
