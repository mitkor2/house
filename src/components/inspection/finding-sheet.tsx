'use client'
import { useState } from 'react'
import { Button, cx, Field, inputClass, SeverityBadge } from '@/components/ui'
import { useCtx, type FindingSeed } from './ctx'
import { AddPhotos, Thumb } from './photos'
import { Sheet } from './sheet'

/** An own observation or an internal note becomes a finding draft. The engineer decides the severity. */
export function FindingSheet({ seed }: { seed: FindingSeed }) {
  const { actions, closeFinding, notify, photos, state, run } = useCtx()
  const [title, setTitle] = useState(seed.title)
  const [observed, setObserved] = useState(seed.observed)
  const [severity, setSeverity] = useState(seed.severity)
  const [picked, setPicked] = useState(seed.photoIds)
  const [saving, setSaving] = useState(false)
  const [tried, setTried] = useState(false)
  const room = seed.scope === 'general' ? 'Общо за имота' : state.rooms.find((r) => r.id === seed.scope)?.name
  const bad = { title: !title.trim(), observed: !observed.trim() }
  async function save() {
    setTried(true)
    if (bad.title || bad.observed) return document.getElementById(bad.title ? 'f-title' : 'f-observed')?.focus()
    if (saving) return
    setSaving(true)
    const done = await run(actions.createManualFinding({ scope: seed.scope, questionKey: seed.questionKey, title: title.trim(), observed: observed.trim(), severity, photoIds: picked }).then(() => true))
    setSaving(false)
    if (done) { closeFinding(); notify('Констатацията е добавена.') }
  }
  return (
    <Sheet title="Нова констатация" onClose={closeFinding} footer={<Button className="w-full" disabled={saving} onClick={() => void save()}>Запиши констатацията</Button>}>
      <p className="text-sm">{room}. Текстът влиза в доклада, прегледайте го.</p>
      <Field id="f-title" label="Заглавие" error={tried && bad.title ? 'Напишете кратко заглавие.' : undefined}>
        <input id="f-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} aria-invalid={tried && bad.title} aria-describedby="f-title-d" className={inputClass} />
      </Field>
      <Field id="f-observed" label="Какво се вижда" error={tried && bad.observed ? 'Опишете какво видяхте.' : undefined}>
        <textarea id="f-observed" rows={3} value={observed} maxLength={4000} onChange={(e) => setObserved(e.target.value)} aria-invalid={tried && bad.observed} aria-describedby="f-observed-d" className={cx(inputClass, 'field-sizing-content min-h-24')} />
      </Field>
      <div role="group" aria-label="Ниво" className="grid grid-cols-2 gap-2">
        {(['yellow', 'red'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={severity === s} onClick={() => setSeverity(s)} className={cx('grid min-h-13 place-items-center rounded-md border', severity === s ? 'border-navy ring-2 ring-navy' : 'border-[#8a93a0]')}><SeverityBadge severity={s} /></button>
        ))}
      </div>
      <div className="space-y-2">
        <p className="font-semibold text-navy">Снимки</p>
        <div className="flex gap-2 overflow-x-auto p-1">
          {photos(seed.scope).map((p, i) => <Thumb key={p.id} photo={p} selected={picked.includes(p.id)} label={`Снимка ${i + 1}`} onClick={() => setPicked((x) => (x.includes(p.id) ? x.filter((id) => id !== p.id) : [...x, p.id]))} />)}
        </div>
        <AddPhotos target={{ scope: seed.scope, questionKey: seed.questionKey }} onAdded={(added) => setPicked((x) => [...x, ...added.map((p) => p.id)])} />
        {severity === 'red' && !picked.length && <p className="text-sm">При предаване червената констатация иска снимка или писмена причина.</p>}
      </div>
    </Sheet>
  )
}
