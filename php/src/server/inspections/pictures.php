<?php
namespace HC\server\inspections\pictures;
use HC\AppError;
use function HC\domain\annotations\annotationGeometry;
use function HC\server\inspections\access\too_large;

/** What sharp did in src/server/inspections/photos.ts. Imagick opens the picture when the server has it, GD does everything else. */
const MAX_PIXELS = 50_000_000;
const REPORT_EDGE = 2000;
const JPEG_QUALITY = 86;
function badImage(): AppError { return new AppError(415, 'Файлът не е снимка във формат JPEG, PNG или WebP, или е повреден.', 'bad_image'); }

/** Decided by the first bytes, before any decoder sees the file. */
function sniff(string $b): ?string {
  if (strlen($b) <= 12) return null;
  if (str_starts_with($b, "\xFF\xD8\xFF")) return 'jpeg';
  if (str_starts_with($b, "\x89PNG\r\n\x1A\n")) return 'png';
  return str_starts_with($b, 'RIFF') && substr($b, 8, 4) === 'WEBP' ? 'webp' : null;
}
/** Both decoders fill the missing part of a cut JPEG with grey, so its end is looked for: FF D9 cannot appear inside the picture data. */
function isComplete(string $b, string $type): bool {
  if ($type !== 'jpeg') return true;
  for ($at = 2; $at + 4 <= strlen($b) && $b[$at] === "\xFF"; $at += 2 + unpack('n', $b, $at + 2)[1]) {
    while (($b[$at + 1] ?? '') === "\xFF") $at++;
    if ($b[$at + 1] === "\xDA") return strpos($b, "\xFF\xD9", $at) !== false;
  }
  return false;
}
/** EXIF orientation 1..8, read directly: the exif extension is not everywhere. */
function orientation(string $b, string $type): int {
  $at = match ($type) { 'jpeg' => strpos(substr($b, 0, 262_144), "Exif\0\0"), 'png' => strpos($b, 'eXIf'), 'webp' => strrpos($b, 'EXIF') };
  if ($at === false) return 1;
  $t = substr($b, $at + ['jpeg' => 6, 'png' => 4, 'webp' => 8][$type], 65_536);
  if (str_starts_with($t, "Exif\0\0")) $t = substr($t, 6);
  if (strlen($t) < 8) return 1;
  $little = str_starts_with($t, "II*\0");
  if (!$little && !str_starts_with($t, "MM\0*")) return 1;
  [$u16, $u32] = $little ? ['v', 'V'] : ['n', 'N'];
  $dir = unpack($u32, $t, 4)[1];
  if ($dir + 2 > strlen($t)) return 1;
  for ($i = 0, $n = unpack($u16, $t, $dir)[1]; $i < $n && ($e = $dir + 2 + 12 * $i) + 12 <= strlen($t); $i++)
    if (unpack($u16, $t, $e)[1] === 0x0112) { $o = unpack($u16, $t, $e + 8)[1]; return $o >= 1 && $o <= 8 ? $o : 1; }
  return 1;
}
/** Raises the limit for one large picture where the hosting allows it. */
function enoughMemory(int $bytes): bool {
  $limit = ini_parse_quantity(ini_get('memory_limit'));
  $need = memory_get_usage() + $bytes;
  return $limit < 0 || $need < $limit || @ini_set('memory_limit', (string) ($need + 16_000_000)) !== false;
}
/** The first frame, already made smaller by Imagick; null when it cannot. */
function openWithImagick(string $data, string $type, int $edge): ?\GdImage {
  if (!class_exists(\Imagick::class)) return null;
  try {
    $im = new \Imagick;
    // libjpeg then reads a smaller picture at once.
    $im->setOption('jpeg:size', 2 * $edge . 'x' . 2 * $edge);
    $im->readImageBlob($data, "photo.$type");
    $im->setIteratorIndex(0);
    $im = $im->getImage();
    if ($im->getImageColorspace() !== \Imagick::COLORSPACE_SRGB) $im->transformImageColorspace(\Imagick::COLORSPACE_SRGB);
    if (max($im->getImageWidth(), $im->getImageHeight()) > $edge) $im->resizeImage($edge, $edge, \Imagick::FILTER_LANCZOS, 1, true);
    $im->stripImage();
    $im->setImageFormat('png');
    $im->setImageCompressionQuality(10);
    return imagecreatefromstring($im->getImageBlob()) ?: null;
  } catch (\ImagickException) { return null; }
}
/**
 * Decodes the whole picture and returns an upright JPEG not larger than $edge, on white, without EXIF, GPS or any other metadata.
 * @return array{jpeg:string,width:int,height:int}
 */
function uprightJpeg(string $data, int $edge, int $quality): array {
  $type = sniff($data);
  $size = $type ? @getimagesizefromstring($data) : false;
  if (!$size || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > MAX_PIXELS || !isComplete($data, $type)) throw badImage();
  $im = openWithImagick($data, $type, $edge);
  if (!$im) {
    if (!enoughMemory((int) ($size[0] * $size[1] * 4.2) + 4 * 2 * $edge * $edge + 8_000_000)) throw too_large();
    $im = @imagecreatefromstring($data) ?: throw badImage();
  }
  [$w, $h] = [imagesx($im), imagesy($im)];
  $scale = min(1, $edge / max($size[0], $size[1]));
  [$width, $height] = [max(1, (int) round($size[0] * $scale)), max(1, (int) round($size[1] * $scale))];
  $out = imagecreatetruecolor($width, $height);
  imagefill($out, 0, 0, 0xFFFFFF);
  imagecopyresampled($out, $im, 0, 0, 0, 0, $width, $height, $w, $h);
  unset($im);
  $o = orientation($data, $type);
  // Angles are counter-clockwise.
  $angle = [3 => 180, 5 => 270, 6 => 270, 7 => 270, 8 => 90][$o] ?? 0;
  if ($angle) $out = imagerotate($out, $angle, 0xFFFFFF);
  if ($o === 2 || $o === 5) imageflip($out, IMG_FLIP_HORIZONTAL);
  if ($o === 4 || $o === 7) imageflip($out, IMG_FLIP_VERTICAL);
  return ['jpeg' => jpeg($out, $quality), 'width' => imagesx($out), 'height' => imagesy($out)];
}
function jpeg(\GdImage $im, int $quality): string {
  imageinterlace($im, true);
  $f = fopen('php://memory', 'w+');
  if (!imagejpeg($im, $f, $quality)) throw new \RuntimeException('cannot write a picture');
  rewind($f);
  return stream_get_contents($f);
}

/** A thick line with round ends. GD smooths only thin lines, so every filled part also gets a thin smooth outline. */
function stroke(\GdImage $im, array $points, float $width, int $color): void {
  $fill = function (array $corners) use ($im, $color) {
    $flat = array_merge(...array_map(fn($p) => [(int) round($p[0]), (int) round($p[1])], $corners));
    imagefilledpolygon($im, $flat, $color);
    imagepolygon($im, $flat, $color);
  };
  $r = $width / 2;
  foreach ($points as $i => [$x, $y]) {
    $fill(array_map(fn($k) => [$x + $r * cos($k * M_PI / 12), $y + $r * sin($k * M_PI / 12)], range(0, 23)));
    if (!isset($points[$i + 1])) break;
    [$x2, $y2] = $points[$i + 1];
    $length = hypot($x2 - $x, $y2 - $y);
    if ($length < 0.5) continue;
    [$nx, $ny] = [($y - $y2) / $length * $r, ($x2 - $x) / $length * $r];
    $fill([[$x + $nx, $y + $ny], [$x2 + $nx, $y2 + $ny], [$x2 - $nx, $y2 - $ny], [$x - $nx, $y - $ny]]);
  }
}
/** The marks on a copy of the picture, with the same geometry as on screen. */
function drawOn(string $report, array $annotations): string {
  $im = imagecreatefromstring($report);
  imageantialias($im, true);
  $shapes = array_map(fn($a) => annotationGeometry($a, imagesx($im), imagesy($im)), $annotations);
  // White edge first: the mark stays visible on dark and on red surfaces.
  foreach ([[0xFFFFFF, 1.8], [0xA83232, 1]] as [$color, $times]) foreach ($shapes as $g) {
    if ($g['type'] === 'circle') $lines = [array_map(fn($k) => [$g['cx'] + $g['rx'] * cos($k * M_PI / 60), $g['cy'] + $g['ry'] * sin($k * M_PI / 60)], range(0, 120))];
    else $lines = array_map(fn($l) => [[$l[0], $l[1]], [$l[2], $l[3]]], $g['lines']);
    foreach ($lines as $points) stroke($im, $points, $g['stroke'] * $times, $color);
  }
  return jpeg($im, JPEG_QUALITY);
}
