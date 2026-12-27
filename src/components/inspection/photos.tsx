'use client'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Annotation, LocalPhoto } from '@/client/inspection/types'
import { Button, buttonClass, cx, inputClass } from '@/components/ui'
import { annotationGeometry, clamp01, isMark } from '@/domain/annotations'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { Sheet } from './sheet'

function Marks({ marks, w, h, fit }: { marks: Annotation[]; w: number; h: number; fit: 'slice' | 'meet' }) {
  if (!w || !h) return null
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={`xMidYMid ${fit}`} className="pointer-events-none absolute inset-0 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {marks.flatMap((a, i) => {
        const g = annotationGeometry(a, w, h)
        // White underlay keeps the mark visible on any picture.
        return [{ stroke: '#fff', k: 2 }, { stroke: '#a83232', k: 1 }].map(({ stroke, k }) =>
          g.type === 'circle'
            ? <ellipse key={`${i}-${k}`} cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} stroke={stroke} strokeWidth={g.stroke * k} />
            : <path key={`${i}-${k}`} d={g.path} stroke={stroke} strokeWidth={g.stroke * k} />)
      })}
    </svg>
  )
}

export function Thumb({ photo, onClick, label, selected }: { photo: LocalPhoto; onClick?: () => void; label: string; selected?: boolean }) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  const picture = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- object URL from the device */}
      <img src={photo.url} alt="" loading="lazy" className="size-full object-cover" onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
      <Marks marks={photo.annotations} {...size} fit="slice" />
      {selected && <span className="absolute right-1 top-1 rounded-full bg-navy p-1 text-white"><Icon name="check" className="size-4" /></span>}
      {!photo.uploaded && <span className="absolute inset-x-0 bottom-0 bg-navy/80 px-1 text-center text-xs text-white">чака</span>}
    </>
  )
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={selected} className={cx('relative size-20 shrink-0 overflow-hidden rounded-md border bg-warm-2', selected ? 'border-navy ring-2 ring-navy' : 'border-line')}>{picture}</button>
  )
}

type Target = { scope: string; questionKey?: string; entryId?: string; kind?: 'photo' | 'plan' }
function useAddPhotos(target: Target, onAdded?: (p: LocalPhoto[]) => void) {
  const { actions, run } = useCtx()
  const [busy, setBusy] = useState(false)
  return {
    busy,
    async add(input: HTMLInputElement) {
      const files = [...(input.files ?? [])]
      if (!files.length) return
      setBusy(true)
      const added = await run(actions.addPhotos(files, target))
      setBusy(false)
      input.value = ''
      if (added) onAdded?.(added)
    },
  }
}
/** The whole label is the file input, so one tap opens the camera. */
function PhotoInput({ camera, busy, add, className, label, children }: { camera: boolean; busy: boolean; add: (i: HTMLInputElement) => Promise<void>; className: string; label: string; children: ReactNode }) {
  return (
    <label className={cx('relative focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sand', className, busy && 'pointer-events-none opacity-50')}>
      <Icon name={camera ? 'camera' : 'gallery'} />{children}
      <input type="file" accept="image/*" aria-label={label} multiple={!camera} capture={camera ? 'environment' : undefined} disabled={busy} className="absolute inset-0 w-full cursor-pointer opacity-0" onChange={(e) => void add(e.currentTarget)} />
    </label>
  )
}
/** Camera and gallery buttons. The photo is attached to the question or room by itself. */
export function AddPhotos({ target, onAdded, compact }: { target: Target; onAdded?: (p: LocalPhoto[]) => void; compact?: boolean }) {
  const { readOnly } = useCtx()
  const p = useAddPhotos(target, onAdded)
  if (readOnly) return null
  const cls = buttonClass('secondary', 'flex-1 !px-3')
  return (
    <div className={cx('flex gap-2', compact && 'max-w-80')}>
      {target.kind !== 'plan' && <PhotoInput {...p} camera className={cls} label="Снимай">{p.busy ? 'Записва се' : 'Снимай'}</PhotoInput>}
      <PhotoInput {...p} camera={false} className={cls} label={target.kind === 'plan' ? 'Качи чертеж' : 'Избери от галерията'}>{target.kind === 'plan' ? 'Качи чертеж' : 'Галерия'}</PhotoInput>
    </div>
  )
}
/** Small version next to every question. */
export function QuickPhoto({ target, className, label }: { target: Target; className: string; label: string }) {
  const p = useAddPhotos(target)
  return (
    <>
      <PhotoInput {...p} camera className={className} label={`Снимка: ${label}`}>{p.busy ? 'Записва се' : 'Снимка'}</PhotoInput>
      <PhotoInput {...p} camera={false} className={cx(className, 'min-w-12 justify-center')} label={`Снимка от галерията: ${label}`}>{null}</PhotoInput>
    </>
  )
}

export function PhotoStrip({ photos }: { photos: LocalPhoto[] }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const open = photos.find((p) => p.id === openId)
  if (!photos.length) return null
  return (
    <>
      <ul className="flex gap-2 overflow-x-auto py-1">
        {photos.map((p, i) => (
          <li key={p.id} className="shrink-0">
            <Thumb photo={p} onClick={() => setOpenId(p.id)} label={`Снимка ${i + 1}${p.caption ? `: ${p.caption}` : ''}. Отвори и отбележи`} />
            {p.caption && <p className="w-20 truncate text-xs">{p.caption}</p>}
          </li>
        ))}
      </ul>
      {open && <PhotoEditor key={open.id} photo={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

/** Marks are kept apart from the picture in relative coordinates; the original never changes. */
function PhotoEditor({ photo, onClose }: { photo: LocalPhoto; onClose: () => void }) {
  const { actions, run, readOnly } = useCtx()
  const [tool, setTool] = useState<Annotation['type']>('circle')
  const [marks, setMarks] = useState(photo.annotations)
  const [drawing, setDrawing] = useState<Annotation | null>(null)
  const [caption, setCaption] = useState(photo.caption ?? '')
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [asking, setAsking] = useState(false)
  const surface = useRef<HTMLDivElement>(null)

  const at = (e: PointerEvent) => {
    const r = surface.current!.getBoundingClientRect()
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }
  }
  const save = (next: Annotation[]) => { setMarks(next); void run(actions.updatePhoto(photo.id, { annotations: next })) }
  const saveCaption = () => {
    const c = caption.trim()
    if (c !== (photo.caption ?? '')) void run(actions.updatePhoto(photo.id, { caption: c || null }))
  }
  const close = () => { saveCaption(); onClose() }

  return (
    <Sheet
      full title={photo.kind === 'plan' ? 'Чертеж' : 'Снимка'} onClose={close}
      footer={readOnly ? undefined : asking ? (
        <div className="mx-auto max-w-3xl space-y-3">
          <p className="font-semibold text-navy">Да изтрием ли снимката? Действието не може да се върне.</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setAsking(false)}>Отказ</Button>
            <Button variant="danger" className="flex-1" onClick={() => { void run(actions.removePhoto(photo.id)); onClose() }}>Изтрий</Button>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-3xl space-y-3">
          <div className="grid grid-cols-4 gap-2">
            {(['circle', 'arrow'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tool === t} onClick={() => setTool(t)} className={cx('flex min-h-12 items-center justify-center gap-1 rounded-md border text-xs min-[420px]:text-sm font-semibold', tool === t ? 'border-navy bg-navy text-white' : 'border-navy text-navy')}>
                <Icon name={t} />{t === 'circle' ? 'Кръг' : 'Стрелка'}
              </button>
            ))}
            <button type="button" disabled={!marks.length} onClick={() => save(marks.slice(0, -1))} className="flex min-h-12 items-center justify-center gap-1 rounded-md border border-navy text-xs font-semibold text-navy min-[420px]:text-sm disabled:opacity-40"><Icon name="undo" />Върни</button>
            <button type="button" onClick={() => setAsking(true)} className="flex min-h-12 items-center justify-center gap-1 rounded-md border border-sev-red text-xs min-[420px]:text-sm font-semibold text-sev-red"><Icon name="trash" />Изтрий</button>
          </div>
          <input value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={saveCaption} maxLength={300} aria-label="Текст под снимката" placeholder="Текст под снимката (по желание)" className={inputClass} />
        </div>
      )}
    >
      <div className="grid h-full place-items-center bg-navy">
        <div
          ref={surface} data-testid="photo-surface"
          className={cx('relative select-none', !readOnly && 'touch-none')}
          onPointerDown={(e) => { if (readOnly || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); setDrawing({ type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y }) }}
          onPointerMove={(e) => { if (!drawing) return; const p = at(e); setDrawing({ ...drawing, x2: p.x, y2: p.y }) }}
          onPointerUp={() => { if (drawing && isMark(drawing)) save([...marks, drawing]); setDrawing(null) }}
          onPointerCancel={() => setDrawing(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- object URL from the device */}
          <img src={photo.url} alt={photo.caption ?? 'Снимка от огледа'} draggable={false} className={cx('block max-w-full', readOnly ? 'max-h-[80dvh]' : 'max-h-[calc(100dvh-13rem)]')} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          <Marks marks={drawing ? [...marks, drawing] : marks} {...size} fit="meet" />
          {!readOnly && !marks.length && !drawing && <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-navy/75 p-2 text-center text-sm text-white">Плъзнете с пръст, за да отбележите дефекта.</p>}
        </div>
      </div>
    </Sheet>
  )
}
