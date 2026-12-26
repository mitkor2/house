'use client'
import { useState, useTransition } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import type { ActionResult } from '@/server/errors'
import { extendLinkAction, resendAction, retryPdfAction, revokeLinkAction, sendAction } from './actions'

const ACTIONS = { resend: resendAction, retryPdf: retryPdfAction, revoke: revokeLinkAction, extend: extendLinkAction }

export function ActionButton({ kind, id, children, done, confirm, label }: { kind: keyof typeof ACTIONS; id: string; children: string; done: string; confirm?: string; label?: string }) {
  const [busy, start] = useTransition()
  const [result, setResult] = useState<ActionResult<void> | null>(null)
  const [asking, setAsking] = useState(false)
  const run = () => start(async () => { setAsking(false); setResult(await ACTIONS[kind](id)) })
  return (
    <div className="space-y-2">
      {asking ? (
        <div className="space-y-2"><p className="text-navy">{confirm}</p><div className="flex gap-2"><Button variant="danger" disabled={busy} onClick={run}>{children}</Button><Button variant="secondary" onClick={() => setAsking(false)}>Не</Button></div></div>
      ) : (
        <Button variant="secondary" aria-label={label} disabled={busy} onClick={confirm ? () => setAsking(true) : run}>{children}</Button>
      )}
      {result && (result.ok ? <p role="status" className="text-sm font-semibold text-sev-green">{done}</p> : <p role="alert" className="text-sm font-semibold text-sev-red">{result.error}</p>)}
    </div>
  )
}
export function SendForm({ inspectionId, email }: { inspectionId: string; email: string | null }) {
  const [value, setValue] = useState(email ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()
  return (
    <form
      className="space-y-3" ref={useErrorFocus(error)} noValidate
      onSubmit={(e) => { e.preventDefault(); start(async () => { setError(null); const r = await sendAction(inspectionId, value); if (!r.ok) setError(Object.values(r.fields ?? {})[0] ?? r.error) }) }}
    >
      {!email && <Notice tone="warn">Клиентът няма имейл. Попитайте го и го въведете тук.</Notice>}
      <Field id="send-email" label="Имейл на клиента" error={error ?? undefined}>
        <input id="send-email" type="email" inputMode="email" autoComplete="off" aria-describedby="send-email-d" aria-invalid={!!error} className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button type="submit" disabled={busy}>Изпрати доклада</Button>
    </form>
  )
}
