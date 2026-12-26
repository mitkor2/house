'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { applyPriceAction, cancelRequestAction, closeRequestAction, returnToCallingAction, setManualPriceAction } from './actions'
import { OFFLINE } from './call-panel'

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle')
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setState('ok') } catch { setState('failed') }
        setTimeout(() => setState('idle'), 2500)
      }}
    >
      <span role="status">{{ idle: 'Копирай номера', ok: 'Копирано', failed: 'Не се копира' }[state]}</span>
    </Button>
  )
}

function useAct() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (fn: () => Promise<{ ok: true } | { ok: false; error: string; fields?: Record<string, string> }>) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      if (!r.ok) setError(Object.values(r.fields ?? {})[0] ?? r.error)
      router.refresh()
      return r.ok
    } catch {
      setError(OFFLINE)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, act }
}

export function ApplyPrice({ requestId, grossCents, label }: { requestId: string; grossCents: number | null; label: string }) {
  const { busy, error, act } = useAct()
  return (
    <div className="space-y-2">
      <Button variant="secondary" disabled={busy} onClick={() => act(() => applyPriceAction(requestId, grossCents))}>{label}</Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}

/** For a package without a price: what was agreed with the client on the phone. */
export function ManualPrice({ requestId, agreedCents, initial }: { requestId: string; agreedCents: number | null; initial: string }) {
  const [price, setPrice] = useState(initial)
  const { busy, error, act } = useAct()
  return (
    <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void act(() => setManualPriceAction(requestId, price, agreedCents)) }}>
      <Field id="manual-price" label="Договорена цена с ДДС, €" hint="Клиентът я вижда на страницата на заявката си." error={error ?? undefined}>
        <input id="manual-price" inputMode="decimal" autoComplete="off" required maxLength={20} value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={!!error} aria-describedby="manual-price-d" className={inputClass} />
      </Field>
      <Button type="submit" variant="secondary" disabled={busy || !price.trim() || price === initial}>Запиши цената</Button>
    </form>
  )
}

/** Cancelling or giving the hour back always needs a reason. */
export function ReasonForm({ requestId, kind }: { requestId: string; kind: 'cancel' | 'return' }) {
  const [reason, setReason] = useState('')
  const { busy, error, act } = useAct()
  const t = {
    cancel: { summary: 'Откажи заявката', hint: 'Ако има запазен час, той се освобождава и изпращаме съобщение.', button: 'Откажи заявката', run: cancelRequestAction },
    return: { summary: 'Освободи часа и върни за обаждане', hint: 'Запазеният час отпада и изпращаме съобщение. За друг час използвайте преместване.', button: 'Освободи часа', run: returnToCallingAction },
  }[kind]
  return (
    <details>
      <summary className="flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">{t.summary}</summary>
      <form className="space-y-4 pt-2" onSubmit={async (e) => { e.preventDefault(); if (await act(() => t.run({ requestId, reason }))) setReason('') }}>
        <Field id={`${kind}-reason`} label="Причина" hint={t.hint}>
          <textarea id={`${kind}-reason`} rows={2} required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${kind}-reason-d`} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant={kind === 'cancel' ? 'danger' : 'secondary'} disabled={busy || !reason.trim()}>{t.button}</Button>
      </form>
    </details>
  )
}

export function CloseRequest({ requestId }: { requestId: string }) {
  const { busy, error, act } = useAct()
  return (
    <div className="space-y-2">
      <Button variant="secondary" disabled={busy} onClick={() => act(() => closeRequestAction(requestId))}>Приключи заявката</Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}
