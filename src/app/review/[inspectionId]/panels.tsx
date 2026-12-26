'use client'
import { useState } from 'react'
import { Failed, FindingCard, useRun } from '@/components/findings/finding-card'
import { Button, Card, Field, inputClass, Notice } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import { countSentences, SUMMARY_MAX_SENTENCES } from '@/domain/findings'
import type { FindingView, PhotoView, TemplateOption } from '@/server/findings/view'
import { approve, reopen, saveFinding, sendBack, start, summary } from './actions'

export function StartReview({ id, label, text }: { id: string; label: string; text: string }) {
  const { pending, failure, run } = useRun()
  return <Card className="space-y-4"><p>{text}</p><Failed failure={failure} /><Button disabled={pending} onClick={() => run(() => start(id))}>{label}</Button></Card>
}
export function ReviewFindings({ id, findings, photos, templates, editable }: { id: string; findings: FindingView[]; photos: PhotoView[]; templates: TemplateOption[]; editable: boolean }) {
  return findings.map((f) => <FindingCard key={f.id} f={f} photos={photos} templates={templates} actions={editable ? { save: saveFinding.bind(null, id) } : null} role="reviewer" />)
}

export function SummaryForm({ id, saved, confirmed }: { id: string; saved: string; confirmed: boolean }) {
  const { pending, failure, run } = useRun()
  const [text, setText] = useState(saved)
  const n = countSentences(text)
  const dirty = text.trim() !== saved
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Обобщение за клиента</h2>
      <Field id="summary" label="До три изречения" hint={`${n} от ${SUMMARY_MAX_SENTENCES} изречения. Само това, което е в констатациите.`} error={failure?.fields?.summary ?? (n > SUMMARY_MAX_SENTENCES ? 'Обобщението е до три изречения.' : undefined)}>
        <textarea id="summary" aria-describedby="summary-d" aria-invalid={!!failure?.fields?.summary || n > SUMMARY_MAX_SENTENCES} rows={5} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {confirmed && !dirty ? <Notice tone="ok">Обобщението е потвърдено.</Notice> : <Notice tone="warn">Обобщението не е потвърдено.</Notice>}
      {!failure?.fields && <Failed failure={failure} />}
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending || !text.trim() || n > SUMMARY_MAX_SENTENCES || (confirmed && !dirty)} onClick={() => run(() => summary(id, text, true))}>Потвърди обобщението</Button>
        <Button variant="secondary" disabled={pending || !dirty || !text.trim() || n > SUMMARY_MAX_SENTENCES} onClick={() => run(() => summary(id, text, false))}>Запиши като чернова</Button>
      </div>
    </Card>
  )
}

function ReasonForm({ id, label, hint, button, danger, send }: { id: string; label: string; hint: string; button: string; danger?: boolean; send: (text: string) => ReturnType<typeof approve> }) {
  const { pending, failure, run } = useRun()
  const [text, setText] = useState('')
  return (
    <form ref={useErrorFocus(failure)} className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); run(() => send(text)) }}>
      <Field id={id} label={label} hint={hint} error={failure?.fields?.reason}>
        <textarea id={id} aria-describedby={`${id}-d`} aria-invalid={!!failure?.fields?.reason} rows={3} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {!failure?.fields && <Failed failure={failure} />}
      <Button type="submit" variant={danger ? 'danger' : 'secondary'} disabled={pending || !text.trim()}>{button}</Button>
    </form>
  )
}
export function Decision({ id, blockers }: { id: string; blockers: string[] }) {
  const { pending, failure, run } = useRun()
  const [sure, setSure] = useState(false)
  return (
    <Card className="space-y-6">
      <div className="space-y-4">
        <h2 className="text-xl">Одобрение</h2>
        {blockers.length > 0 && <Notice tone="warn"><p className="font-semibold">Преди одобрение:</p><ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
        <p>Одобреният доклад се заключва и тръгва към клиента. По-късна поправка е нова версия.</p>
        <Failed failure={failure} />
        {sure ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending || blockers.length > 0} onClick={() => run(() => approve(id))}>{pending ? 'Одобряваме…' : 'Да, одобри'}</Button>
            <Button variant="quiet" onClick={() => setSure(false)}>Отказ</Button>
          </div>
        ) : <Button disabled={blockers.length > 0} onClick={() => setSure(true)}>Одобри доклада</Button>}
      </div>
      <div className="border-t border-line pt-5">
        <ReasonForm id="return-note" label="Върни на инженера" hint="Напишете какво да поправи. Инженерът получава бележката." button="Върни с бележка" send={(t) => sendBack(id, t)} />
      </div>
    </Card>
  )
}
export function Reopen({ id }: { id: string }) {
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Поправка след одобрение</h2>
      <ReasonForm id="reopen" label="Причина за поправката" hint="Причината влиза в новата версия на доклада и клиентът я вижда. Старата версия се пази." button="Отвори за поправка" danger send={(t) => reopen(id, t)} />
    </Card>
  )
}
