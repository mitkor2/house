<?php
namespace HC\server\report\pdf;
use Mpdf\{HTMLParserMode, Mpdf};
use function HC\cfg;
use function HC\domain\report\view\reportLabel;
use function HC\server\report\html\{footer, reportParts};
use function HC\server\report\photos\{loadPhotos, toJpeg};
use const HC\domain\report\view\reportTitle;
use const HC\server\report\html\CSS;

const ASSETS = __DIR__ . '/../../../assets';
const DOT = ['red' => [0xA83232, 0xFFFFFF], 'yellow' => [0xE0AE35, 0x0B2239]];

function mpdf(string $footer = ''): Mpdf {
  if (!is_dir($tmp = cfg()['tmp_dir'])) @mkdir($tmp, 0700, true);
  $pdf = new Mpdf([
    'mode' => 'utf-8', 'format' => 'A4', 'margin_left' => 18, 'margin_right' => 18, 'margin_top' => 15, 'margin_bottom' => 20, 'margin_footer' => 9, 'margin_header' => 0,
    'tempDir' => $tmp, 'fontDir' => [ASSETS], 'default_font' => 'manrope', 'exposeVersion' => false,
    'fontdata' => ['manrope' => ['R' => 'ManropeBG-Regular.ttf', 'B' => 'ManropeBG-SemiBold.ttf'], 'manropebold' => ['R' => 'ManropeBG-Bold.ttf'], 'dejavusanscondensed' => ['R' => 'DejaVuSansCondensed.ttf']],
    'useSubstitutions' => false,
    'shrink_tables_to_fit' => 1, 'h2bookmarks' => ['H2' => 0, 'H3' => 1], 'autoLangToFont' => false, 'autoScriptToLang' => false,
  ]);
  $pdf->WriteHTML(CSS, HTMLParserMode::HEADER_CSS);
  if ($footer !== '') $pdf->SetHTMLFooter($footer);
  return $pdf;
}
/** The numbered points are drawn into the picture, so they cannot move away from it. Four times larger first, for smooth edges. */
function planWithDots(string $jpeg, array $plan, array $findings): string {
  $img = imagecreatefromstring($jpeg);
  [$w, $h] = [imagesx($img), imagesy($img)];
  $level = array_column($findings, 'severity', 'number');
  // The plan is at most 173 x 150 mm on paper and a point is 6.4 mm wide.
  $size = (int) round(6.4 * max($w / 173, $h / 150));
  $big = $size * 4;
  foreach ($plan['points'] as $p) {
    [$fill, $ink] = DOT[$level[$p['findingNumber']]];
    $dot = imagecreatetruecolor($big, $big);
    imagealphablending($dot, false);
    imagesavealpha($dot, true);
    imagefill($dot, 0, 0, 0x7FFFFFFF);
    imagealphablending($dot, true);
    imagefilledellipse($dot, intdiv($big, 2), intdiv($big, 2), $big - 4, $big - 4, 0xFFFFFF);
    imagefilledellipse($dot, intdiv($big, 2), intdiv($big, 2), (int) ($big * 0.84), (int) ($big * 0.84), $fill);
    $text = (string) $p['findingNumber'];
    $pt = $big * (strlen($text) > 2 ? 0.27 : 0.35);
    $b = imagettfbbox($pt, 0, ASSETS . '/ManropeBG-Bold.ttf', $text);
    imagettftext($dot, $pt, 0, (int) (($big - $b[2] - $b[0]) / 2), (int) (($big - $b[7] - $b[1]) / 2), $ink, ASSETS . '/ManropeBG-Bold.ttf', $text);
    imagecopyresampled($img, $dot, (int) round($p['x'] * $w - $size / 2), (int) round($p['y'] * $h - $size / 2), 0, 0, $size, $size, $big, $big);
  }
  return toJpeg($img);
}
/** Tells how high a piece of the report is, on a sheet of its own. mPDF's own page-break-inside leaves coloured cells behind on the old page. */
final class Height {
  private ?Mpdf $pdf = null;
  private int $n = 0;
  public function __construct(private array $names) {}
  /** Null when it needs more than one page. */
  public function of(string $html): ?float {
    // The sizes of pictures are written in the HTML, so one white point stands for all of them.
    if (!$this->pdf || ++$this->n % 40 === 0) {
      $dot = toJpeg(imagecreatetruecolor(1, 1));
      $this->pdf = mpdf();
      foreach ($this->names as $n) $this->pdf->imageVars[$n] = $dot;
    }
    $this->pdf->AddPage();
    $page = $this->pdf->page;
    $this->pdf->WriteHTML($html, HTMLParserMode::HTML_BODY);
    return $this->pdf->page === $page ? $this->pdf->y - $this->pdf->tMargin : null;
  }
}
/** @param ?array $photos what loadPhotos() gives */
function renderPdf(array $s, ?array $photos = null, bool $draft = false): string {
  $photos ??= loadPhotos($s);
  $level = error_reporting(E_ERROR | E_PARSE); // mPDF's own notices are not errors of ours
  try {
    $pdf = mpdf(footer($s, $draft));
    if ($draft) {
      $pdf->SetWatermarkText('ЧЕРНОВА', 0.09);
      $pdf->watermark_font = 'manropebold';
      $pdf->showWatermarkText = true;
    }
    $pdf->SetTitle(reportTitle . ' ' . reportLabel($s));
    $pdf->SetCreator('House Check');
    $pdf->currentLang = 'bg-BG';
    $pdf->imageVars['logo'] = file_get_contents(ASSETS . '/logo.png');
    // The plain plan stays too: the same picture may also belong to a finding.
    if ($s['plan']) $pdf->imageVars['plan'] = planWithDots($photos[$s['plan']['photo']['id']]['jpeg'], $s['plan'], $s['findings']);
    foreach ($photos as $id => $p) { $pdf->imageVars[$id] = $p['jpeg']; unset($photos[$id]['jpeg'], $p); }
    $height = new Height(array_keys($pdf->imageVars));
    foreach (reportParts($s, $photos) as $i => [$html, $together]) {
      // The margin above a heading does not count at the top of a page.
      $h = $i ? $height->of($together) : null;
      if ($h !== null && $pdf->y + $h + (str_starts_with($together, '<h2>') ? 8 : (str_starts_with($together, '<h3>') ? 5 : 0)) > $pdf->h - $pdf->bMargin) $pdf->AddPage();
      $pdf->WriteHTML($html, HTMLParserMode::HTML_BODY);
    }
    return $pdf->OutputBinaryData();
  } finally { error_reporting($level); }
}
