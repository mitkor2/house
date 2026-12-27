<?php
namespace HC\domain\annotations;

/**
 * Geometry of a mark in pixels of a w × h picture, the same as on screen (src/domain/annotations.ts).
 * circle: {type, stroke, cx, cy, rx, ry}, an ellipse inscribed in the box between the two corners.
 * arrow: {type, stroke, lines: [x1,y1,x2,y2][]}, from (x1,y1) to its head at (x2,y2).
 */
function annotationGeometry(array $a, int|float $w, int|float $h): array {
  $stroke = max(2, min($w, $h) * 0.009);
  [$x1, $y1, $x2, $y2] = [$a['x1'] * $w, $a['y1'] * $h, $a['x2'] * $w, $a['y2'] * $h];
  if ($a['type'] === 'circle') return ['type' => 'circle', 'stroke' => $stroke, 'cx' => ($x1 + $x2) / 2, 'cy' => ($y1 + $y2) / 2, 'rx' => abs($x2 - $x1) / 2, 'ry' => abs($y2 - $y1) / 2];
  $angle = atan2($y2 - $y1, $x2 - $x1);
  $size = $stroke * 5;
  $lines = [[$x1, $y1, $x2, $y2]];
  foreach ([0.5, -0.5] as $d) $lines[] = [$x2 - $size * cos($angle + $d), $y2 - $size * sin($angle + $d), $x2, $y2];
  return ['type' => 'arrow', 'stroke' => $stroke, 'lines' => $lines];
}
