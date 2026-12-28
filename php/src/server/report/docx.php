<?php
namespace HC\server\report\docx;
use function HC\cfg;
use function HC\domain\report\view\{byRoom, companyRows, facts, firstSteps, inventoryRow, isShort, notCheckedGroups, noteRows, orToFill, problemWord, reportLabel, reportSubtitle, roomRows, severityWord, surface};
use const HC\domain\labels\SEVERITY_MEANING;
use const HC\domain\report\view\{DRAFT_NOTE, GREEN_MEANING, INVENTORY_HEAD, NO_FINDINGS, NO_RECOMMENDATION, NOTES_INTRO, reportTitle};

/** Word file written as OOXML by hand: a fixed set of paragraphs and tables is less code than a library around it. */
const FONT = 'Manrope BG';
const NAVY = '0B2239';
const FILL = ['red' => 'A83232', 'yellow' => 'E0AE35', 'green' => '3F7D5B'];
const INK = ['red' => 'FFFFFF', 'yellow' => NAVY, 'green' => 'FFFFFF'];
/** 174 mm in twentieths of a point. */
const WIDTH = 9865;
const EMU = 9525;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n";

/** Escaped, without the control characters XML does not allow. */
function x(string $s): string { return htmlspecialchars(preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', mb_scrub($s)), ENT_XML1 | ENT_QUOTES); }
/** @param array $o {bold?, color?, size?} size in half points */
function run(string $inner, array $o = []): string {
  $p = (!empty($o['bold']) ? '<w:b/>' : '') . (isset($o['color']) ? "<w:color w:val=\"{$o['color']}\"/>" : '') . (isset($o['size']) ? "<w:sz w:val=\"{$o['size']}\"/>" : '');
  return '<w:r>' . ($p !== '' ? "<w:rPr>$p</w:rPr>" : '') . "$inner</w:r>";
}
/** A line break in the text stays one. */
function text(string $s, array $o = []): string {
  $out = '';
  foreach (preg_split('/\r\n|\r|\n/', $s) as $i => $line) $out .= run(($i ? '<w:br/>' : '') . '<w:t xml:space="preserve">' . x($line) . '</w:t>', $o);
  return $out;
}
/** $props in the order of the schema: pStyle, keepNext, numPr, spacing, ind, jc. */
function p(string $runs, string $props = ''): string { return '<w:p>' . ($props !== '' ? "<w:pPr>$props</w:pPr>" : '') . "$runs</w:p>"; }
function after(int $n): string { return "<w:spacing w:after=\"$n\"/>"; }
function para(string $s, array $o = []): string { return p(text($s, $o), after(100)); }
function labelled(string $label, string $s): string { return p(text("$label: ", ['bold' => true, 'color' => NAVY]) . text($s), after(80)); }
function heading(string $s, int $level = 1): string { return p(text($s), "<w:pStyle w:val=\"Heading$level\"/><w:keepNext/>"); }
function gap(): string { return p('', after(60)); }

/** Cell content that is ready XML; a plain string is text, ['severity' => 'red'] a coloured cell with its word. */
final class Blocks { public function __construct(public string $xml) {} }

/** @param list<list<string|array|Blocks>> $rows */
function table(array $rows, array $widths, ?array $head = null): string {
  $col = array_map(fn($w) => (int) round(WIDTH * $w / array_sum($widths)), $widths);
  $cell = function (string|array|Blocks $c, int $i, bool $bold) use ($col): string {
    $sev = is_array($c) ? $c['severity'] : null;
    return "<w:tc><w:tcPr><w:tcW w:w=\"{$col[$i]}\" w:type=\"dxa\"/>" . ($sev ? '<w:shd w:val="clear" w:color="auto" w:fill="' . FILL[$sev] . '"/><w:vAlign w:val="center"/>' : '') . '</w:tcPr>'
      . ($sev ? p(text(severityWord($sev), ['bold' => true, 'color' => INK[$sev]]), '<w:jc w:val="center"/>') : ($c instanceof Blocks ? $c->xml : p(text($c, $bold ? ['bold' => true, 'color' => NAVY] : [])))) . '</w:tc>';
  };
  $line = fn(string $side) => "<w:$side w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"DCD5CC\"/>";
  $none = fn(string $side) => "<w:$side w:val=\"nil\"/>";
  $margin = fn(string $side, int $w) => "<w:$side w:w=\"$w\" w:type=\"dxa\"/>";
  $xml = '<w:tbl><w:tblPr><w:tblW w:w="' . WIDTH . '" w:type="dxa"/><w:tblBorders>' . $line('top') . $none('left') . $line('bottom') . $none('right') . $line('insideH') . $none('insideV') . '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>'
    . $margin('top', 60) . $margin('left', 80) . $margin('bottom', 60) . $margin('right', 80) . '</w:tblCellMar></w:tblPr><w:tblGrid>' . implode('', array_map(fn($w) => "<w:gridCol w:w=\"$w\"/>", $col)) . '</w:tblGrid>';
  if ($head) $xml .= '<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' . implode('', array_map(fn($h, $i) => $cell($h, $i, true), $head, array_keys($head))) . '</w:tr>';
  foreach ($rows as $r) $xml .= '<w:tr><w:trPr><w:cantSplit/></w:trPr>' . implode('', array_map(fn($c, $i) => $cell($c, $i, !$head && $i === 0), $r, array_keys($r))) . '</w:tr>';
  return "$xml</w:tbl>";
}

/** Collects the pictures; every photo is stored once. */
final class Media {
  /** @var array<string,array{name:string,data:string}> */
  public array $files = [];
  private int $n = 0;
  public function draw(string $key, string $ext, string $data, int $w, int $h, string $alt): string {
    $this->files[$key] ??= ['name' => 'image' . (count($this->files) + 1) . ".$ext", 'data' => $data];
    $rid = 'rImg' . (array_search($key, array_keys($this->files), true) + 1);
    $id = ++$this->n;
    [$cx, $cy, $alt] = [$w * EMU, $h * EMU, x($alt)];
    return run("<w:drawing><wp:inline xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"$cx\" cy=\"$cy\"/><wp:docPr id=\"$id\" name=\"Picture $id\" descr=\"$alt\"/>"
      . '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      . "<pic:nvPicPr><pic:cNvPr id=\"$id\" name=\"Picture $id\" descr=\"$alt\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"$rid\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>"
      . "<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"$cx\" cy=\"$cy\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>");
  }
  /** Whole photo, never cropped, with its caption below. */
  public function photo(array $photos, array $p, int $maxW, int $maxH): string {
    $img = $photos[$p['id']] ?? throw new \RuntimeException("photo {$p['id']} was not loaded");
    $k = min($maxW / $img['width'], $maxH / $img['height']);
    return p($this->draw($p['id'], 'jpg', $img['jpeg'], max(1, (int) round($img['width'] * $k)), max(1, (int) round($img['height'] * $k)), $p['caption'] ?? 'Снимка'), $p['caption'] ? '<w:keepNext/>' : '')
      . ($p['caption'] ? p(text($p['caption'], ['size' => 16])) : '');
  }
}

/** Same sections, order and texts as the PDF. */
function body(array $s, array $photos, Media $m): string {
  $asset = dirname(__DIR__, 3) . '/assets/logo.png';
  $unchecked = notCheckedGroups($s);
  $steps = firstSteps($s);
  $o = p($m->draw('logo', 'png', file_get_contents($asset), 155, 64, 'House Check'), after(200)) . p(text(reportTitle), '<w:pStyle w:val="Title"/>') . para(reportSubtitle($s)) . table(facts($s), [27, 73]);
  $o .= heading('Накратко') . table(array_map(fn($k) => [['severity' => $k], (string) $s['counts'][$k]], ['red', 'yellow', 'green']), [20, 80]) . gap();
  if (!$s['findings']) $o .= para(NO_FINDINGS);
  if ($s['summary']) $o .= para($s['summary']);
  if ($steps) $o .= heading('Какво да направите първо') . table(array_map(fn($g) => [$g['due'], new Blocks(implode('', array_map(fn($f) => labelled("{$f['number']}. {$f['title']} ({$f['room']})", $f['recommendation']), $g['findings'])))], $steps), [27, 73]);
  if ($s['findings']) {
    $o .= heading('Къде са констатациите');
    // Points cannot be drawn over a picture in Word; the PDF carries the numbered plan.
    if ($s['plan']) $o .= $m->photo($photos, ['id' => $s['plan']['photo']['id'], 'caption' => 'Точките по номера са в PDF доклада.'], 640, 420);
    $rows = [];
    foreach (byRoom($s['findings']) as $g) foreach ($g['rows'] as $f) $rows[] = [$g['room'], "{$f['number']}. {$f['title']}", ['severity' => $f['severity']]];
    $o .= table($rows, [28, 56, 16], ['Помещение', 'Констатация', 'Ниво']) . heading('Констатации и препоръки') . table(array_map(fn($f) => [
      $f['photos'] ? new Blocks(implode('', array_map(fn($p) => $m->photo($photos, $p, 190, 210), $f['photos']))) : '–',
      new Blocks(p(text("{$f['number']}. {$f['title']}", ['bold' => true, 'color' => NAVY, 'size' => 22])) . p(text($f['room'], ['color' => '80592F']), after(80)) . para($f['observed'])
        . ($f['measurement'] ? labelled('Измерено', $f['measurement']) : '') . ($f['norm'] ? labelled('Норма', $f['norm']) : '') . labelled('Препоръка', $f['recommendation'] ?: NO_RECOMMENDATION) . ($f['specialist'] ? labelled('Специалист', $f['specialist']) : '')),
      ['severity' => $f['severity']],
    ], $s['findings']), [32, 53, 15]);
  }
  if ($s['notes']) $o .= heading('За сведение') . para(NOTES_INTRO) . table(noteRows($s), [30, 70], ['Помещение', 'Отбелязано']);
  if ($s['rooms']) {
    $o .= heading('По помещения');
    if (isShort($s)) $o .= table(array_map(fn($r) => [$r['name'], $r['dimensions'] ?? '–', $r['area'] ?? '–', surface($r, 'Стени'), surface($r, 'Таван'), surface($r, 'Под')], array_values(array_filter($s['rooms'], fn($r) => $r['dimensions'] || $r['surfaces']))), [16, 19, 11, 18, 18, 18], ['Помещение', 'Размери', 'Площ', 'Стени', 'Таван', 'Под']);
    else foreach ($s['rooms'] as $r) $o .= heading($r['name'], 2) . (($rows = roomRows($r)) ? table($rows, [35, 65]) : '') . (!empty($r['conclusion']) ? gap() . labelled('Извод', $r['conclusion']) : '');
  }
  if ($s['measurements']) $o .= heading('Измервания с уред') . table(array_map(fn($x) => [
    $x['room'], $x['device'] ?: '–', $x['place'] ?: '–', $x['value'] ?: '–', problemWord($x['problem']), $x['photo'] ? new Blocks($m->photo($photos, ['caption' => null] + $x['photo'], 110, 110)) : '–',
  ], $s['measurements']), [18, 17, 18, 15, 12, 20], ['Помещение', 'Уред', 'Място', 'Показание', 'Показва проблем', 'Снимка']);
  if ($s['inventory']) $o .= heading('Опис на мебели и уреди') . table(array_map(inventoryRow(...), $s['inventory']), [14, 16, 8, 14, 18, 14, 16], INVENTORY_HEAD);
  if ($s['ok']) $o .= heading('Какво е наред') . table(array_map(fn($x) => [$x['room'], implode('; ', $x['items'])], $s['ok']), [25, 75], ['Помещение', 'Проверено и отбелязано като добро']);
  if ($unchecked || $s['outOfScope']) {
    $o .= heading('Какво не е проверено и защо');
    $rows = [];
    foreach ($unchecked as $g) foreach ($g['reasons'] as $r) $rows[] = [$g['room'], implode('; ', $r['items']), $r['reason']];
    if ($rows) $o .= table($rows, [25, 48, 27], ['Помещение', 'Непроверено', 'Причина']) . gap();
    foreach ($s['outOfScope'] as $t) $o .= p(text($t), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
  }
  $o .= heading('Какво означават нивата') . table(array_map(fn($k) => [['severity' => $k], SEVERITY_MEANING[$k] . ($k === 'green' ? ' ' . GREEN_MEANING : '')], ['red', 'yellow', 'green']), [16, 84]);
  $o .= heading('Обхват на доклада') . ($s['texts']['scope'] ? para($s['texts']['scope']) : '') . para($s['texts']['disclaimer'], ['bold' => true]);
  $o .= heading('Подпис') . para('Извършил огледа: ' . orToFill($s['engineerName']) . ', инженер        Подпис: ______________________') . para('Одобрил доклада: ' . orToFill($s['reviewerName']) . '        Подпис: ______________________');
  return $o . heading('Данни на фирмата', 2) . table(companyRows($s), [27, 73]) . p('');
}

function styles(): string {
  $font = '<w:rFonts w:ascii="' . FONT . '" w:hAnsi="' . FONT . '" w:cs="' . FONT . '" w:eastAsia="' . FONT . '"/>';
  $head = fn(string $id, string $name, int $size, string $spacing, int $level) => "<w:style w:type=\"paragraph\" w:styleId=\"$id\"><w:name w:val=\"$name\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr><w:keepNext/>$spacing"
    . ($level >= 0 ? "<w:outlineLvl w:val=\"$level\"/>" : '') . '</w:pPr><w:rPr><w:b/><w:color w:val="' . NAVY . "\"/><w:sz w:val=\"$size\"/></w:rPr></w:style>";
  return HEAD . '<w:styles ' . NS . "><w:docDefaults><w:rPrDefault><w:rPr>$font<w:color w:val=\"3B4A5A\"/><w:sz w:val=\"20\"/><w:szCs w:val=\"20\"/><w:lang w:val=\"bg-BG\"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>"
    . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    . $head('Title', 'Title', 44, '', -1) . $head('Heading1', 'heading 1', 28, '<w:spacing w:before="360" w:after="120"/>', 0) . $head('Heading2', 'heading 2', 22, '<w:spacing w:before="200" w:after="80"/>', 1) . '</w:styles>';
}
/** Word wants embedded fonts with the first 32 bytes mixed with the key (ECMA-376, part 4, 2.8.1). */
function obfuscated(string $font, string $guid): string {
  $key = strrev(hex2bin(str_replace('-', '', $guid)));
  return (substr($font, 0, 32) ^ ($key . $key)) . substr($font, 32);
}

/** Editable copy for the team, built from the same frozen snapshot. Clients get the PDF only. */
function reportDocx(array $s, array $photos, bool $draft = false): string {
  $m = new Media;
  $body = ($draft ? p(text(DRAFT_NOTE . '.', ['bold' => true, 'size' => 28, 'color' => FILL['red']]), after(160)) : '') . body($s, $photos, $m);
  $rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  $rels = fn(array $list) => HEAD . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' . implode('', array_map(fn($r) => "<Relationship Id=\"$r[0]\" Type=\"$r[1]\" Target=\"$r[2]\"/>", $list)) . '</Relationships>';
  $links = [['rStyles', "$rel/styles", 'styles.xml'], ['rNumbering', "$rel/numbering", 'numbering.xml'], ['rFonts', "$rel/fontTable", 'fontTable.xml'], ['rSettings', "$rel/settings", 'settings.xml'], ['rFooter', "$rel/footer", 'footer1.xml']];
  $w = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  $files = [
    '[Content_Types].xml' => HEAD . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>'
      . "<Override PartName=\"/word/document.xml\" ContentType=\"$w.document.main+xml\"/>" . implode('', array_map(fn($p, $t) => "<Override PartName=\"/word/$p.xml\" ContentType=\"$w.$t+xml\"/>", ['styles', 'numbering', 'fontTable', 'settings', 'footer1'], ['styles', 'numbering', 'fontTable', 'settings', 'footer']))
      . '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    '_rels/.rels' => $rels([['rId1', "$rel/officeDocument", 'word/document.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml' => HEAD . '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>House Check</dc:creator><dc:title>' . x(reportTitle . ' ' . reportLabel($s)) . '</dc:title></cp:coreProperties>',
    'word/document.xml' => HEAD . '<w:document ' . NS . "><w:body>$body<w:sectPr><w:footerReference w:type=\"default\" r:id=\"rFooter\"/><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"900\" w:right=\"1020\" w:bottom=\"1000\" w:left=\"1020\" w:header=\"708\" w:footer=\"500\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>",
    'word/footer1.xml' => HEAD . '<w:ftr ' . NS . '>' . p(text('Доклад ' . reportLabel($s) . ($draft ? '. ' . DRAFT_NOTE : '') . '   |   housecheck.bg   |   страница ', ['size' => 16]) . field('PAGE') . text(' от ', ['size' => 16]) . field('NUMPAGES'), '<w:jc w:val="center"/>') . '</w:ftr>',
    'word/styles.xml' => styles(),
    'word/settings.xml' => HEAD . '<w:settings ' . NS . '><w:embedTrueTypeFonts/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>',
    'word/numbering.xml' => HEAD . '<w:numbering ' . NS . '><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
  ];
  $fonts = [];
  foreach (['Regular', 'Bold'] as $i => $name) {
    $guid = sprintf('9F1C6A0%d-52B4-4D0E-8C3A-7E5D2B1A6F4%d', $i, $i);
    $files["word/fonts/font$i.odttf"] = obfuscated(file_get_contents(dirname(__DIR__, 3) . "/assets/ManropeBG-$name.ttf"), $guid);
    $fonts[] = "<w:embed$name r:id=\"rId$i\" w:fontKey=\"{" . $guid . '}"/>';
  }
  $files['word/fontTable.xml'] = HEAD . '<w:fonts ' . NS . '><w:font w:name="' . FONT . '">' . implode('', $fonts) . '</w:font></w:fonts>';
  $files['word/_rels/fontTable.xml.rels'] = $rels([['rId0', "$rel/font", 'fonts/font0.odttf'], ['rId1', "$rel/font", 'fonts/font1.odttf']]);
  foreach (array_values($m->files) as $i => $f) { $files["word/media/{$f['name']}"] = $f['data']; $links[] = ['rImg' . ($i + 1), "$rel/image", "media/{$f['name']}"]; }
  $files['word/_rels/document.xml.rels'] = $rels($links);
  return zip($files);
}
function field(string $name): string { return implode('', array_map(fn($t) => run($t, ['size' => 16]), ['<w:fldChar w:fldCharType="begin"/>', "<w:instrText xml:space=\"preserve\"> $name </w:instrText>", '<w:fldChar w:fldCharType="separate"/>', '<w:t>1</w:t>', '<w:fldChar w:fldCharType="end"/>'])); }

/** @param array<string,string> $files */
function zip(array $files): string {
  $dir = cfg()['tmp_dir'];
  if (!is_dir($dir)) @mkdir($dir, 0700, true);
  $tmp = tempnam($dir, 'docx');
  try {
    $z = new \ZipArchive;
    if ($z->open($tmp, \ZipArchive::OVERWRITE) !== true) throw new \RuntimeException('cannot write the Word file');
    foreach ($files as $name => $data) { $z->addFromString($name, $data); if (preg_match('/\.(jpg|png)$/', $name)) $z->setCompressionName($name, \ZipArchive::CM_STORE); }
    if (!$z->close()) throw new \RuntimeException('cannot write the Word file');
    return file_get_contents($tmp);
  } finally { @unlink($tmp); }
}
