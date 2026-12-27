<?php
namespace HC\server\report\photos;
use function HC\domain\report\view\photosOf;
use function HC\server\storage\storage;

/** A picture as an upright JPEG no larger than $size, on white. @return array{jpeg:string,width:int,height:int} */
function printCopy(string $bytes, int $size): array {
  $src = @imagecreatefromstring($bytes) ?: throw new \RuntimeException('a photo cannot be read');
  $turn = str_starts_with($bytes, "\xFF\xD8") ? orientation($bytes) : 1;
  unset($bytes);
  if (in_array($turn, [2, 4, 5, 7], true)) imageflip($src, $turn === 4 ? IMG_FLIP_VERTICAL : IMG_FLIP_HORIZONTAL);
  if ($angle = [3 => 180, 5 => 90, 6 => 270, 7 => 270, 8 => 90][$turn] ?? 0) $src = imagerotate($src, $angle, 0);
  [$w, $h] = [imagesx($src), imagesy($src)];
  $k = min(1, $size / max($w, $h));
  [$nw, $nh] = [max(1, (int) round($w * $k)), max(1, (int) round($h * $k))];
  $out = imagecreatetruecolor($nw, $nh);
  imagefill($out, 0, 0, 0xFFFFFF);
  imagecopyresampled($out, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
  unset($src);
  return ['jpeg' => toJpeg($out), 'width' => $nw, 'height' => $nh];
}
function toJpeg(\GdImage $img): string {
  ob_start();
  try { imagejpeg($img, null, 82); return (string) ob_get_contents(); } finally { ob_end_clean(); }
}
function orientation(string $jpeg): int {
  $f = fopen('php://temp', 'r+b');
  fwrite($f, substr($jpeg, 0, 131072));
  rewind($f);
  try { return (int) (@exif_read_data($f)['Orientation'] ?? 1); } catch (\Throwable) { return 1; } finally { fclose($f); }
}
/** Print-size copies by photo id. A missing file is an error: a report must never quietly lose a picture. */
function loadPhotos(array $s): array {
  $map = [];
  foreach (photosOf($s) as $p) $map[$p['id']] = printCopy(storage()->get($p['storageKey']), $p['id'] === ($s['plan']['photo']['id'] ?? null) ? 1800 : 1100);
  return $map;
}
