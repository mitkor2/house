'use client'
import { useRef } from 'react'
import { cx } from '@/components/ui'
import type { PhotoView } from '@/server/findings/view'

/** The photo with the engineer's marks. A white edge under the red keeps them visible on any picture. */
function Marked({ photo, className, alt, contain }: { photo: PhotoView; className?: string; alt: string; contain?: boolean }) {
  return (
    <span className={cx('relative overflow-hidden bg-warm-2', contain ? 'mx-auto block w-fit' : 'block', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, already resized */}
      <img src={photo.url} alt={alt} loading="lazy" className={contain ? 'block h-auto max-h-[78dvh] w-auto max-w-full' : 'h-full w-full object-cover'} />
      {photo.annotations.length > 0 && (
        <svg aria-hidden viewBox={`0 0 ${photo.width} ${photo.height}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
          {(['#fff', '#a83232'] as const).map((stroke, pass) => (
            <g key={stroke} stroke={stroke} fill="none" strokeLinecap="round" strokeWidth={(photo.width / 100) * (pass ? 1 : 1.8)}>
              {photo.annotations.map((a, n) => {
                const [x1, y1, x2, y2] = [a.x1 * photo.width, a.y1 * photo.height, a.x2 * photo.width, a.y2 * photo.height]
                if (a.type === 'circle') return <ellipse key={n} cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} />
                const [angle, head] = [Math.atan2(y2 - y1, x2 - x1), photo.width / 25]
                const tip = (d: number) => `${x2 - head * Math.cos(angle + d)} ${y2 - head * Math.sin(angle + d)}`
                return <path key={n} d={`M${x1} ${y1}L${x2} ${y2}M${tip(0.5)}L${x2} ${y2}L${tip(-0.5)}`} />
              })}
            </g>
          ))}
        </svg>
      )}
    </span>
  )
}

export function Thumb({ photo, label }: { photo: PhotoView; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const alt = photo.caption || label
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-label={`Отвори снимка: ${alt}`} className="block rounded border border-line">
        <Marked photo={photo} alt="" className="h-20 w-24 rounded" />
      </button>
      <dialog ref={dialog} aria-label={alt} onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close() }} className="m-auto max-h-[96dvh] max-w-[96vw] rounded-card bg-white p-3 backdrop:bg-navy/80">
        <div className="mb-2 flex items-center justify-between gap-4">
          <p className="text-navy">{alt}</p>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-12 px-3 font-semibold text-navy underline underline-offset-4">Затвори</button>
        </div>
        <Marked photo={photo} alt={alt} contain />
      </dialog>
    </>
  )
}
export function Thumbs({ photos, label }: { photos: PhotoView[]; label: string }) {
  if (!photos.length) return null
  return <ul className="flex flex-wrap gap-2">{photos.map((p, n) => <li key={p.id}><Thumb photo={p} label={`${label}, снимка ${n + 1}`} /></li>)}</ul>
}
export function PhotoPicker({ photos, scope, selected, onChange }: { photos: PhotoView[]; scope: string; selected: string[]; onChange: (ids: string[]) => void }) {
  if (!photos.length) return <p className="text-sm">Още няма качени снимки. Добавете ги във въпросника.</p>
  // Photos of the same room come first.
  const sorted = [...photos].sort((a, b) => Number(b.scope === scope) - Number(a.scope === scope))
  return (
    <ul className="flex max-h-72 flex-wrap gap-2 overflow-y-auto p-1">
      {sorted.map((p, n) => {
        const on = selected.includes(p.id)
        return (
          <li key={p.id}>
            <button
              type="button" aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((id) => id !== p.id) : [...selected, p.id])}
              className={cx('relative block rounded border-2 text-sm', on ? 'border-navy bg-navy text-white' : 'border-line bg-white')}
            >
              <Marked photo={p} alt="" className="h-20 w-24" />
              <span className="sr-only">Снимка {n + 1}{p.caption && `: ${p.caption}`}, </span>
              <span className="block py-1">{on ? 'Избрана' : 'Избери'}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
