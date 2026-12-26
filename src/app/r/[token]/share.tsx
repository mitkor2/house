'use client'
import { useState, useTransition } from 'react'
import { Button, Card, Field, inputClass, Notice } from '@/components/ui'
import { createShareAction, revokeShareAction } from './actions'

type Row = { id: string; label: string | null; created: string; opened: string | null; expires: string | null }

export function Share({ token, shares }: { token: string; shares: Row[] }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()

  const create = () => start(async () => {
    setError(null); setCopied(false)
    const r = await createShareAction({ token, label })
    if (!r.ok) return setError(r.error)
    setUrl(r.data.url); setLabel('')
  })
  const revoke = (id: string) => start(async () => {
    setError(null)
    const r = await revokeShareAction({ token, linkId: id })
    if (!r.ok) setError(r.error)
    else setUrl(null)
  })
  const copy = async () => {
    try { await navigator.clipboard.writeText(url!); setCopied(true) } catch { setError('Копирайте линка ръчно.') }
  }
  return (
    <>
      <Button variant="secondary" className="w-full sm:ml-3 sm:w-auto" aria-expanded={open} aria-controls="share" onClick={() => setOpen(!open)}>Сподели</Button>
      {open && (
        <Card id="share" className="mt-4 space-y-4">
          <p>Докладът е Ваш. Който получи линка, вижда доклада и може да го свали. Можете да го спрете по всяко време.</p>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create() }}>
            <Field id="share-label" label="За кого е линкът" hint="Например: брокер, банка, близък човек" optional>
              <input id="share-label" aria-describedby="share-label-d" className={inputClass} maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <Button type="submit" disabled={busy}>Направи линк</Button>
          </form>
          {error && <Notice tone="error">{error}</Notice>}
          {url && (
            <Notice tone="ok">
              <p className="font-semibold">Линкът е готов. Копирайте го сега, после няма да се показва.</p>
              <input readOnly aria-label="Линк за споделяне" className={`${inputClass} my-2`} value={url} onFocus={(e) => e.target.select()} />
              <Button variant="secondary" onClick={copy}><span aria-live="polite">{copied ? 'Копирано' : 'Копирай'}</span></Button>
            </Notice>
          )}
          {shares.length > 0 && (
            <div>
              <h2 className="mb-1 text-lg">Активни линкове</h2>
              <ul className="divide-y divide-line border-y border-line">
                {shares.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0"><span className="block break-words font-semibold text-navy">{s.label ?? 'Без име'}</span><span className="text-sm">Създаден {s.created}. {s.opened ? `Отворен ${s.opened}.` : 'Още не е отварян.'}{s.expires && ` Важи до ${s.expires}.`}</span></span>
                    <Button variant="secondary" disabled={busy} aria-label={`Спри линка ${s.label ?? 'без име'}`} onClick={() => revoke(s.id)}>Спри</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </>
  )
}
