'use client'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { Button, buttonClass, Card, cx, Field, inputClass, Notice } from '@/components/ui'
import { CALL_OUTCOME_LABEL } from '@/domain/labels'
import { recordCallAction, resumeCallingAction } from './actions'

type Outcome = keyof typeof CALL_OUTCOME_LABEL
const REASONS = ['Отказа се от имота', 'Цената', 'Избра друг', 'Вече не му е нужно']
/** Long enough to swallow a second tap, too short to notice. */
const COOLDOWN_MS = 1200
export const OFFLINE = 'Няма връзка. Нищо не е изгубено, опитайте отново.'

/** Wall-clock time in Sofia, whatever the device is set to. */
function sofiaIn(minutes: number) {
  const s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia', dateStyle: 'short', timeStyle: 'short' }).format(Date.now() + minutes * 60_000)
  return { date: s.slice(0, 10), time: s.slice(11, 16) }
}

export function CallPanel({ requestId, noAnswerCount, needsDecision }: { requestId: string; noAnswerCount: number; needsDecision: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState<'call_later' | 'declined' | null>(null)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [callback, setCallback] = useState({ date: '', time: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  /** The same content sent again after a lost answer keeps its id, so the server writes it once. */
  const attempt = useRef<{ content: string; id: string } | null>(null)

  async function run(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: () => string) {
    setBusy(true)
    setMessage(null)
    try {
      const r = await fn()
      if (r.ok) {
        setMessage({ tone: 'ok', text: done() })
        router.refresh()
        await new Promise((resolve) => setTimeout(resolve, COOLDOWN_MS))
      } else setMessage({ tone: 'error', text: r.error })
    } catch {
      setMessage({ tone: 'error', text: OFFLINE })
    }
    setBusy(false)
  }
  const record = (outcome: Outcome) => {
    const input = { requestId, outcome, note: outcome === 'declined' ? reason : note, callback: outcome === 'call_later' ? callback : undefined }
    const content = JSON.stringify(input)
    if (attempt.current?.content !== content) attempt.current = { content, id: crypto.randomUUID() }
    const { id } = attempt.current
    return run(() => recordCallAction({ ...input, attemptId: id }), () => {
      attempt.current = null
      setOpen(null)
      setNote('')
      setReason('')
      return `Записано: ${CALL_OUTCOME_LABEL[outcome]}.`
    })
  }
  const openLater = () => {
    setCallback(sofiaIn(60))
    setOpen(open === 'call_later' ? null : 'call_later')
  }
  const chip = (label: string, active: boolean, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={active} onClick={onClick} className={cx('min-h-12 rounded-md border px-4 font-semibold', active ? 'border-navy bg-navy text-white' : 'border-[#8a93a0] bg-white text-navy')}>{label}</button>
  )
  const later: [string, () => { date: string; time: string }][] = [
    ['След 1 час', () => sofiaIn(60)], ['След 3 часа', () => sofiaIn(180)], ['Утре в 10:00', () => ({ date: sofiaIn(24 * 60).date, time: '10:00' })],
  ]
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl">Как мина обаждането?</h2>
        {noAnswerCount > 0 && <span>Без отговор: {noAnswerCount}</span>}
      </div>
      {needsDecision && (
        <Notice tone="warn">
          <p className="font-semibold">Заявката чака решение.</p>
          <p>Клиентът не вдига. Продължете с обажданията, уговорете час за ново обаждане или откажете заявката.</p>
          <Button variant="secondary" className="mt-3" disabled={busy} onClick={() => run(() => resumeCallingAction(requestId), () => 'Продължаваме с обажданията.')}>Продължи с обажданията</Button>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Button className="min-h-16" disabled={busy} onClick={() => record('talked')}>{CALL_OUTCOME_LABEL.talked}</Button>
        <Button className="min-h-16" variant="secondary" disabled={busy} onClick={() => record('no_answer')}>{CALL_OUTCOME_LABEL.no_answer}</Button>
        <Button className="min-h-16 px-3" variant="secondary" disabled={busy} aria-expanded={open === 'call_later'} onClick={openLater}>{CALL_OUTCOME_LABEL.call_later}</Button>
        <Button className="min-h-16" variant="secondary" disabled={busy} aria-expanded={open === 'declined'} onClick={() => setOpen(open === 'declined' ? null : 'declined')}>{CALL_OUTCOME_LABEL.declined}</Button>
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {open === 'call_later' && (
        <div className="space-y-4 rounded-md bg-warm p-4">
          <div className="flex flex-wrap gap-2">
            {later.map(([label, value]) => chip(label, false, () => setCallback(value())))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="cb-date" label="Дата"><input id="cb-date" type="date" value={callback.date} onChange={(e) => setCallback({ ...callback, date: e.target.value })} className={inputClass} /></Field>
            <Field id="cb-time" label="Час"><input id="cb-time" type="time" value={callback.time} onChange={(e) => setCallback({ ...callback, time: e.target.value })} className={inputClass} /></Field>
          </div>
          <Button className="w-full sm:w-auto" disabled={busy || !callback.date || !callback.time} onClick={() => record('call_later')}>Запиши часа</Button>
        </div>
      )}
      {open === 'declined' && (
        <div className="space-y-4 rounded-md bg-warm p-4">
          <div className="flex flex-wrap gap-2">{REASONS.map((r) => chip(r, reason === r, () => setReason(r)))}</div>
          <Field id="decline-reason" label="Причина" hint="Заявката се отказва. Ако има запазен час, той се освобождава и изпращаме съобщение.">
            <textarea id="decline-reason" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby="decline-reason-d" className={inputClass} />
          </Field>
          <button type="button" disabled={busy || !reason.trim()} onClick={() => record('declined')} className={buttonClass('danger', 'w-full sm:w-auto')}>Запиши отказа</button>
        </div>
      )}
      {open !== 'declined' && (
        <Field id="call-note" label="Бележка от разговора" optional hint="Записва се заедно с резултата.">
          <textarea id="call-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby="call-note-d" className={inputClass} />
        </Field>
      )}
    </Card>
  )
}
