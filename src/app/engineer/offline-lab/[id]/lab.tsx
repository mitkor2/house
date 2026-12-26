'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useInspection } from '@/client/inspection/store'
import { Button } from '@/components/ui'

export function Lab({ id }: { id: string }) {
  const { state, actions, error } = useInspection(id)
  const [failed, setFailed] = useState('')
  if (error) return <p role="alert">{error}</p>
  if (!state) return <p>Зареждане…</p>
  const run = (p: Promise<unknown>) => void p.then(() => setFailed(''), (e: Error) => setFailed(e.message))
  const { save } = state
  return (
    <div className="space-y-4">
      <p data-testid="save">{save.kind === 'saved' ? 'Записано' : save.kind === 'waiting' ? `Чака връзка (${save.count})` : `Грешка: ${save.message}`}</p>
      {failed && <p role="alert">{failed}</p>}
      <Link href="/engineer">Моите огледи</Link>
      {!state.setupConfirmed && (
        <Button onClick={() => run(actions.confirmSetup(state.context, [{ id: crypto.randomUUID(), kind: 'bedroom', name: 'Спалня 1', sortOrder: 0 }]))}>Потвърдете с една спалня</Button>
      )}
      <Button onClick={() => run(actions.addRoom('bedroom', `Спалня ${state.rooms.length + 1}`))}>Добави спалня</Button>
      {state.rooms.map((r) => (
        <section key={r.id} aria-label={r.name}>
          <h2>{r.name}</h2>
          {['walls', 'ceiling', 'floor'].map((q) => (
            <p key={q} data-testid={`${r.name}-${q}`}>
              {['Добро', 'Компрометирано'].map((v) => <Button key={v} onClick={() => run(actions.setAnswer(r.id, q, { t: 'choice', v }))}>{v}</Button>)}
              <output>{state.answers.flatMap((a) => (a.scope === r.id && a.questionKey === q && a.value.t === 'choice' ? [a.value.v] : []))}</output>
            </p>
          ))}
          <label>Снимки<input type="file" multiple accept="image/*" onChange={(e) => run(actions.addPhotos([...(e.target.files ?? [])], { scope: r.id }))} /></label>
        </section>
      ))}
      {/* eslint-disable-next-line @next/next/no-img-element -- object URLs */}
      {state.photos.map((p) => <img key={p.id} src={p.url} alt="Снимка" width={40} data-uploaded={p.uploaded} />)}
    </div>
  )
}
