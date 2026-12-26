export type AnnotationShape = { type: 'arrow' | 'circle'; x1: number; y1: number; x2: number; y2: number }

/**
 * Geometry of a mark in pixels of a w × h picture. Shared so screens and rendered copies look the same.
 * arrow: from (x1,y1) to its head at (x2,y2). circle: ellipse inscribed in the box between the two corners.
 */
export function annotationGeometry(a: AnnotationShape, w: number, h: number) {
  const stroke = Math.max(2, Math.min(w, h) * 0.009)
  const [x1, y1, x2, y2] = [a.x1 * w, a.y1 * h, a.x2 * w, a.y2 * h]
  if (a.type === 'circle') return { type: 'circle' as const, stroke, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, rx: Math.abs(x2 - x1) / 2, ry: Math.abs(y2 - y1) / 2 }
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const size = stroke * 5
  const wing = (d: number) => [x2 - size * Math.cos(angle + d), y2 - size * Math.sin(angle + d)].map((n) => n.toFixed(1)).join(' ')
  return { type: 'arrow' as const, stroke, path: `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}M${wing(0.5)}L${x2.toFixed(1)} ${y2.toFixed(1)}L${wing(-0.5)}` }
}
/** A tap or a tiny slip is not a mark. */
export const isMark = (a: AnnotationShape) => Math.hypot(a.x2 - a.x1, a.y2 - a.y1) > 0.02
export const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
