import 'server-only'
import { annotationGeometry } from '@/domain/annotations'
import type { Annotation } from '@/domain/sync'

/** Marks for the report copy, with the same geometry as on screen. */
export function annotationsSvg(list: Annotation[], width: number, height: number): string {
  const shapes = list.map((a) => annotationGeometry(a, width, height))
  const draw = (color: string, times: number) => shapes.map((g) => {
    const style = `fill="none" stroke="${color}" stroke-width="${g.stroke * times}" stroke-linecap="round" stroke-linejoin="round"`
    return g.type === 'circle' ? `<ellipse cx="${g.cx}" cy="${g.cy}" rx="${g.rx}" ry="${g.ry}" ${style}/>` : `<path d="${g.path}" ${style}/>`
  }).join('')
  // White edge first: the mark stays visible on dark and on red surfaces.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${draw('#FFFFFF', 1.8)}${draw('#A83232', 1)}</svg>`
}
