'use client'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import { Badge, Button, Card, cx, Field, inputClass, Notice, SeverityBadge } from '@/components/ui'
import { DUE_LABEL, SEVERITY_LABEL } from '@/domain/labels'
import type { ActionResult } from '@/server/errors'
import type { FindingPatch } from '@/server/findings/edit'
import type { FindingView, PhotoView, TemplateOption } from '@/server/findings/view'
import { useErrorFocus } from '@/components/ui/error-focus'
import { PhotoPicker, Thumbs } from './photo'

type Failure = Extract<ActionResult, { ok: false }>
/** Runs a server action, keeps its error, refreshes the page when it worked. */
export function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failure, setFailure] = useState<Failure | null>(null)
  const run = (fn: () => Promise<ActionResult<unknown>>, then?: () => void) =>
    start(async () => {
      const r = await fn().catch((): Failure => ({ ok: false, error: 'Няма връзка. Опитайте отново.', code: 'offline' }))
      setFailure(r.ok ? null : r)
      if (r.ok) { then?.(); router.refresh() }
    })
  return { pending, failure, run, clear: () => setFailure(null) }
}
export const Failed = ({ failure }: { failure: Failure | null }) =>
  failure && <Notice tone="error">{failure.error}</Notice>

export type CardActions = {
  save: (findingId: string, patch: FindingPatch) => Promise<ActionResult>
  dismiss?: (findingId: string, reason: string) => Promise<ActionResult>
}
export function FindingCard({ f, photos, templates, actions, role }: { f: FindingView; photos: PhotoView[]; templates: TemplateOption[]; actions: CardActions | null; role: 'engineer' | 'reviewer' }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'dismiss'>('view')
  const editButton = useRef<HTMLButtonElement>(null)
  // The form replaced the button that opened it; hand the focus back.
  const close = () => { flushSync(() => setMode('view')); editButton.current?.focus() }
  const own = f.photoIds.map((id) => photos.find((p) => p.id === id)).filter((p) => !!p)
  const defect = f.severity === 'red' || f.severity === 'yellow'
  const edge = { red: 'border-l-sev-red', yellow: 'border-l-sev-yellow', green: 'border-l-sev-green', info: 'border-l-line' }[f.severity]
  return (
    <Card id={`f-${f.id}`} className={cx('scroll-mt-4 space-y-4 border-l-4', edge)}>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {f.number !== null && <span className="font-bold text-navy">№ {f.number}</span>}
          <SeverityBadge severity={f.severity} />
          <span>{f.room}</span>
          {f.manual && <Badge>Добавена от инженера</Badge>}
        </div>
        <h3 className="text-lg [overflow-wrap:anywhere]">{f.title}</h3>
      </header>
      {mode === 'edit' && actions ? (
        <EditForm f={f} photos={photos} templates={templates} role={role} save={actions.save} close={close} />
      ) : (
        <>
          <dl className="space-y-2 [overflow-wrap:anywhere]">
            <Row term="Какво видяхме">{f.observed}</Row>
            {f.measurement && <Row term="Измерване">{f.measurement}</Row>}
            {defect && <Row term="Препоръка">{f.recommendation ?? <strong className="text-sev-red">Няма препоръка. Нужна е преди одобрение.</strong>}</Row>}
            {f.specialist && <Row term="Специалист">{f.specialist}</Row>}
            {f.due && <Row term="Срок">{DUE_LABEL[f.due]}</Row>}
          </dl>
          <Thumbs photos={own} label={f.title} />
          {f.severity === 'red' && !own.length && (
            f.noPhotoReason ? <p className="text-sm"><b className="text-navy">Без снимка:</b> {f.noPhotoReason}</p>
              : <Notice tone="warn">Няма снимка. Добавете снимка или напишете причина.</Notice>
          )}
          <Internal f={f} />
          {mode === 'dismiss' && actions?.dismiss ? (
            <DismissForm f={f} dismiss={actions.dismiss} close={close} />
          ) : actions && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" ref={editButton} onClick={() => setMode('edit')} aria-label={`Редактирай: ${f.title}`}>Редактирай</Button>
              {actions.dismiss && !f.locked && <Button variant="quiet" onClick={() => setMode('dismiss')} aria-label={`Отхвърли: ${f.title}`}>Отхвърли</Button>}
            </div>
          )}
        </>
      )}
    </Card>
  )
}
const Row = ({ term, children }: { term: string; children: React.ReactNode }) => (
  <div><dt className="text-sm font-semibold text-navy">{term}</dt><dd className="whitespace-pre-line">{children}</dd></div>
)
/** What staff see and the client never does. */
function Internal({ f }: { f: FindingView }) {
  const changed = f.severity !== f.suggestedSeverity
  if (!f.question && !f.note && !changed && !f.unconfirmedNorm) return null
  return (
    <div className="space-y-1 rounded-md bg-warm p-3 text-sm [overflow-wrap:anywhere]">
      <p className="font-semibold text-navy">Вътрешно, не влиза в доклада</p>
      {f.question && <p>Въпрос: {f.question}. <span className="whitespace-pre-line">Отговор: <b>{f.answer}</b></span></p>}
      {f.note && <p>Бележка на инженера: {f.note}</p>}
      {changed && <p>Предложено ниво: {SEVERITY_LABEL[f.suggestedSeverity]}.{f.severityReason && ` Причина за промяната: ${f.severityReason}`}</p>}
      {f.unconfirmedNorm && <p>Нормата чака потвърждение от инженер. Докладът няма да я цитира.</p>}
      {f.locked && <p>Парапет под нормата остава червен. Ако мярката е грешна, поправете я във въпросника.</p>}
    </div>
  )
}

export function AdviceFields({ id, value, onChange, templates, errors }: {
  id: string
  value: { recommendation: string; specialist: string; due: string }
  onChange: (v: { recommendation: string; specialist: string; due: string }) => void
  templates: TemplateOption[]
  errors?: Record<string, string>
}) {
  return (
    <>
      <Field id={`${id}-tpl`} label="Готова препоръка" optional hint="Попълва препоръката, специалиста и срока. После ги редактирайте.">
        <select id={`${id}-tpl`} aria-describedby={`${id}-tpl-d`} className={inputClass} value="" onChange={(e) => {
          const t = templates.find((x) => x.id === e.target.value)
          if (t) onChange({ recommendation: t.text, specialist: t.specialist ?? '', due: t.due ?? '' })
        }}>
          <option value="">Изберете</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </Field>
      <Field id={`${id}-rec`} label="Препоръка" error={errors?.recommendation}>
        <textarea id={`${id}-rec`} aria-describedby={`${id}-rec-d`} aria-invalid={!!errors?.recommendation} rows={4} className={inputClass} value={value.recommendation} onChange={(e) => onChange({ ...value, recommendation: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-spec`} label="Специалист" optional error={errors?.specialist}>
          <input id={`${id}-spec`} aria-describedby={`${id}-spec-d`} aria-invalid={!!errors?.specialist} className={inputClass} value={value.specialist} onChange={(e) => onChange({ ...value, specialist: e.target.value })} />
        </Field>
        <Field id={`${id}-due`} label="Срок" optional>
          <select id={`${id}-due`} aria-describedby={`${id}-due-d`} className={inputClass} value={value.due} onChange={(e) => onChange({ ...value, due: e.target.value })}>
            <option value="">Без срок</option>
            {Object.entries(DUE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
    </>
  )
}
export type Due = NonNullable<FindingView['due']>

const LEVELS = ['red', 'yellow', 'info'] as const
export function LevelPicker({ name, value, onChange, levels = LEVELS, disabled }: { name: string; value: string; onChange: (v: (typeof LEVELS)[number]) => void; levels?: readonly (typeof LEVELS)[number][]; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="font-semibold text-navy">Ниво</legend>
      <div className="flex flex-wrap gap-2">
        {levels.map((s) => (
          <label key={s} className={cx('flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 px-3', value === s ? 'border-navy bg-warm' : 'border-line bg-white', disabled && 'opacity-60')}>
            <input type="radio" name={name} value={s} checked={value === s} onChange={() => onChange(s)} className="size-5 accent-navy" />
            <SeverityBadge severity={s} />
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function EditForm({ f, photos, templates, role, save, close }: { f: FindingView; photos: PhotoView[]; templates: TemplateOption[]; role: 'engineer' | 'reviewer'; save: CardActions['save']; close: () => void }) {
  const { pending, failure, run } = useRun()
  const [text, setText] = useState({ title: f.title, observed: f.observed, noPhotoReason: f.noPhotoReason ?? '' })
  const [advice, setAdvice] = useState({ recommendation: f.recommendation ?? '', specialist: f.specialist ?? '', due: f.due ?? '' })
  const [severity, setSeverity] = useState(f.severity)
  const [reason, setReason] = useState('')
  const [photoIds, setPhotoIds] = useState(f.photoIds)
  const id = `e-${f.id}`
  const errors = failure?.fields
  const needsReason = severity !== f.severity && !(role === 'engineer' && severity === f.suggestedSeverity)
  const submit = () => {
    // Only what this person changed, so a fresher text underneath is never overwritten by a stale form.
    const patch: FindingPatch = {}
    if (text.title.trim() !== f.title) patch.title = text.title
    if (text.observed.trim() !== f.observed) patch.observed = text.observed
    if (text.noPhotoReason.trim() !== (f.noPhotoReason ?? '')) patch.noPhotoReason = text.noPhotoReason
    if (advice.recommendation.trim() !== (f.recommendation ?? '')) patch.recommendation = advice.recommendation
    if (advice.specialist.trim() !== (f.specialist ?? '')) patch.specialist = advice.specialist
    if (advice.due !== (f.due ?? '')) patch.due = (advice.due || null) as Due | null
    if (severity !== f.severity && severity !== 'green') Object.assign(patch, { severity, severityReason: reason })
    if (photoIds.join() !== f.photoIds.join()) patch.photoIds = photoIds
    if (!Object.keys(patch).length) return close()
    run(() => save(f.id, patch), close)
  }
  return (
    <form ref={useErrorFocus(failure)} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
      <Field id={`${id}-title`} label="Заглавие" error={errors?.title}>
        <input id={`${id}-title`} aria-describedby={`${id}-title-d`} aria-invalid={!!errors?.title} autoFocus className={inputClass} value={text.title} onChange={(e) => setText({ ...text, title: e.target.value })} />
      </Field>
      <Field id={`${id}-obs`} label="Какво видяхме" hint="Само видяното и измереното. Без предположения за причината." error={errors?.observed}>
        <textarea id={`${id}-obs`} aria-describedby={`${id}-obs-d`} aria-invalid={!!errors?.observed} rows={4} className={inputClass} value={text.observed} onChange={(e) => setText({ ...text, observed: e.target.value })} />
      </Field>
      {f.note && (
        <div className="rounded-md bg-warm p-3 text-sm">
          <p><b className="text-navy">Вътрешна бележка:</b> {f.note}</p>
          <Button variant="quiet" className="px-0 text-left" onClick={() => setText({ ...text, observed: `${text.observed.trim()} ${f.note}` })}>Добави бележката към текста за клиента</Button>
        </div>
      )}
      <LevelPicker name={`${id}-sev`} value={severity} onChange={setSeverity} disabled={f.locked} />
      {f.locked && <p className="text-sm">Парапет под нормата остава червен.</p>}
      {errors?.severity && <p role="alert" className="text-sm font-semibold text-sev-red">{errors.severity}</p>}
      {needsReason && (
        <Field id={`${id}-why`} label="Защо сменяте нивото" hint="Вътрешно, не влиза в доклада." error={errors?.severityReason}>
          <textarea id={`${id}-why`} aria-describedby={`${id}-why-d`} aria-invalid={!!errors?.severityReason} rows={2} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      {severity !== 'info' && <AdviceFields id={id} value={advice} onChange={setAdvice} templates={templates} errors={errors} />}
      <div className="space-y-1.5">
        <p className="font-semibold text-navy">Снимки към констатацията</p>
        <PhotoPicker photos={photos} scope={f.scope} selected={photoIds} onChange={setPhotoIds} />
      </div>
      {severity === 'red' && !photoIds.length && (
        <Field id={`${id}-nop`} label="Защо няма снимка" hint="Без снимка или причина огледът не може да се предаде." error={errors?.noPhotoReason}>
          <textarea id={`${id}-nop`} aria-describedby={`${id}-nop-d`} aria-invalid={!!errors?.noPhotoReason} rows={2} className={inputClass} value={text.noPhotoReason} onChange={(e) => setText({ ...text, noPhotoReason: e.target.value })} />
        </Field>
      )}
      <Failed failure={failure} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending ? 'Записваме…' : 'Запиши'}</Button>
        <Button variant="quiet" onClick={close}>Отказ</Button>
      </div>
    </form>
  )
}

function DismissForm({ f, dismiss, close }: { f: FindingView; dismiss: NonNullable<CardActions['dismiss']>; close: () => void }) {
  const { pending, failure, run } = useRun()
  const [reason, setReason] = useState('')
  const id = `d-${f.id}`
  return (
    <form ref={useErrorFocus(failure)} className="space-y-3 border-t border-line pt-4" noValidate onSubmit={(e) => { e.preventDefault(); run(() => dismiss(f.id, reason)) }}>
      <Field id={id} label="Защо отхвърляте констатацията" hint="Проверяващият вижда причината. Тя не влиза в доклада." error={failure?.fields?.reason}>
        <textarea id={id} aria-describedby={`${id}-d`} aria-invalid={!!failure?.fields?.reason} autoFocus rows={2} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {!failure?.fields && <Failed failure={failure} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" disabled={pending}>Отхвърли</Button>
        <Button variant="quiet" onClick={close}>Отказ</Button>
      </div>
    </form>
  )
}

export function Dismissed({ list, restore }: { list: FindingView[]; restore?: (findingId: string) => Promise<ActionResult> }) {
  const { pending, failure, run } = useRun()
  return (
    <section className="space-y-3">
      <h2 className="text-xl">Отхвърлени предложения ({list.length})</h2>
      <Card className="divide-y divide-line py-0 sm:py-0">
        {list.map((f) => (
          <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <p className="min-w-0 [overflow-wrap:anywhere]"><b className="text-navy">{f.title}</b> ({f.room})<br />Причина: {f.dismissedReason}</p>
            {restore && <Button variant="secondary" disabled={pending} onClick={() => run(() => restore(f.id))} aria-label={`Върни: ${f.title}`}>Върни</Button>}
          </div>
        ))}
      </Card>
      <Failed failure={failure} />
    </section>
  )
}
