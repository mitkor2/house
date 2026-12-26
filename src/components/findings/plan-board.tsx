'use client'
import { useState } from 'react'
import { Button, Card, Field, inputClass } from '@/components/ui'
import type { ActionResult } from '@/server/errors'
import type { FindingView, PhotoView } from '@/server/findings/view'
import { Failed, useRun } from './finding-card'

const STEP = 0.02
const clamp = (n: number) => Math.min(1, Math.max(0, n))
type Point = { x: number; y: number }

/** Numbered points on the uploaded plan. Read-only without `place`. */
export function PlanBoard({ plan, findings, place }: { plan: PhotoView; findings: FindingView[]; place?: (findingId: string, planId: string, point: Point | null) => Promise<ActionResult> }) {
  const numbered = findings.filter((f) => f.number !== null)
  const [chosen, setChosen] = useState('')
  const { pending, failure, run } = useRun()
  const current = numbered.find((f) => f.id === chosen)
  const move = (p: Point) => current && place && !pending && run(() => place(current.id, plan.id, { x: clamp(p.x), y: clamp(p.y) }))
  const image = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link */}
      <img src={plan.url} alt={place ? '' : 'Чертеж на жилището'} className="block w-full" draggable={false} />
      {numbered.map((f) => f.plan && (
        <span key={f.id} aria-hidden={!!place} title={f.title} style={{ left: `${f.plan.x * 100}%`, top: `${f.plan.y * 100}%` }}
          className={`pointer-events-none absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-sm font-bold ${f.severity === 'red' ? 'bg-sev-red text-white' : 'bg-sev-yellow text-navy'} ${f.id === chosen ? 'ring-4 ring-navy' : ''}`}>{f.number}</span>
      ))}
    </>
  )
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Къде са констатациите</h2>
      {place && (
        <Field id="plan-f" label="Констатация за поставяне" optional hint="Изберете констатация и докоснете мястото ѝ върху чертежа. С клавиатура: стрелките местят точката.">
          <select id="plan-f" aria-describedby="plan-f-d" className={inputClass} value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="">Изберете</option>
            {numbered.map((f) => <option key={f.id} value={f.id}>№ {f.number} {f.title} ({f.room}){f.plan ? ', поставена' : ''}</option>)}
          </select>
        </Field>
      )}
      {place ? (
        <button
          type="button" disabled={!current}
          className="relative block w-full overflow-hidden border border-line disabled:cursor-default"
          onClick={(e) => {
            // Enter and Space report no position: start from the middle.
            if (e.detail === 0) return move(current?.plan ?? { x: 0.5, y: 0.5 })
            const r = e.currentTarget.getBoundingClientRect()
            move({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
          }}
          onKeyDown={(e) => {
            const d = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key]
            if (!d || !current) return
            e.preventDefault()
            const p = current.plan ?? { x: 0.5, y: 0.5 }
            move({ x: p.x + d[0]!, y: p.y + d[1]! })
          }}
        ><span className="sr-only">{current ? `Постави № ${current.number} върху чертежа` : 'Първо изберете констатация'}</span>{image}</button>
      ) : <div className="relative overflow-hidden border border-line">{image}</div>}
      {place && current?.plan && <Button variant="secondary" disabled={pending} onClick={() => run(() => place(current.id, plan.id, null))}>Махни точка № {current.number}</Button>}
      <Failed failure={failure} />
    </Card>
  )
}
