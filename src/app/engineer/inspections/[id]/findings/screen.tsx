'use client'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useCallback, useRef, useState } from 'react'
import { AdviceFields, Dismissed, Failed, FindingCard, LevelPicker, useRun, type Due } from '@/components/findings/finding-card'
import { PhotoPicker } from '@/components/findings/photo'
import { PlanBoard } from '@/components/findings/plan-board'
import { Button, ButtonLink, Card, Field, inputClass, Notice } from '@/components/ui'
import { useErrorFocus } from '@/components/ui/error-focus'
import type { MissingItem } from '@/domain/checklist/completeness'
import type { FindingView, PhotoView, TemplateOption } from '@/server/findings/view'
import { addFinding, dismiss, place, restore, saveFinding, submit } from './actions'
import type { SyncStatus } from './sync-gate'

// The device store exists only in the browser.
const SyncGate = dynamic(() => import('./sync-gate').then((m) => m.SyncGate), { ssr: false })
const SYNC_UNKNOWN: SyncStatus = { clear: false, message: 'Проверяваме дали всичко от устройството е изпратено…', loading: true }

type Props = {
  id: string
  editable: boolean
  findings: FindingView[]
  photos: PhotoView[]
  plan: PhotoView | null
  templates: TemplateOption[]
  scopes: { scope: string; title: string }[]
  missing: MissingItem[]
}
export function FindingsScreen({ id, editable, findings, photos, plan, templates, scopes, missing }: Props) {
  const active = findings.filter((f) => f.active)
  const defects = active.filter((f) => f.number !== null)
  const notes = active.filter((f) => f.number === null)
  const dismissed = findings.filter((f) => f.dismissedReason)
  const actions = editable ? { save: saveFinding.bind(null, id), dismiss: dismiss.bind(null, id) } : null
  const card = (f: FindingView) => <FindingCard key={f.id} f={f} photos={photos} templates={templates} actions={actions} role="engineer" />
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h2 className="text-xl">Констатации ({defects.length})</h2>
        {defects.length ? defects.map(card) : <Card>Няма червени и жълти констатации по въведените отговори.</Card>}
        {editable && <AddForm id={id} photos={photos} templates={templates} scopes={scopes} />}
      </section>
      {notes.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl">Само за информация ({notes.length})</h2>
          <p>Не са дефекти. Влизат в доклада като бележки.</p>
          {notes.map(card)}
        </section>
      )}
      {dismissed.length > 0 && <Dismissed list={dismissed} restore={editable ? restore.bind(null, id) : undefined} />}
      {plan ? <PlanBoard plan={plan} findings={active} place={editable ? place.bind(null, id) : undefined} />
        : editable && <Card><h2 className="mb-2 text-xl">Къде са констатациите</h2>Няма качен чертеж. Докладът ще ги покаже по помещения.</Card>}
      {editable && <SubmitPanel id={id} missing={missing} noPhoto={defects.filter((f) => f.severity === 'red' && !f.photoIds.length && !f.noPhotoReason)} />}
    </div>
  )
}

const EMPTY = { scope: 'general', title: '', observed: '', recommendation: '', specialist: '', due: '' }
function AddForm({ id, photos, templates, scopes }: Pick<Props, 'id' | 'photos' | 'templates' | 'scopes'>) {
  const { pending, failure, run, clear } = useRun()
  const [open, setOpen] = useState(false)
  const [v, setV] = useState(EMPTY)
  const [severity, setSeverity] = useState<'red' | 'yellow'>('yellow')
  const [photoIds, setPhotoIds] = useState<string[]>([])
  // One id per filled form: pressing twice or retrying after a lost answer adds one finding.
  const key = useRef<string | null>(null)
  const form = useErrorFocus(failure)
  if (!open) return <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setOpen(true)}>Добави констатация</Button>
  const close = () => { setOpen(false); setV(EMPTY); setPhotoIds([]); setSeverity('yellow'); key.current = null; clear() }
  const errors = failure?.fields
  return (
    <Card>
      <form ref={form} className="space-y-4" noValidate onSubmit={(e) => {
        e.preventDefault()
        key.current ??= crypto.randomUUID()
        const findingId = key.current
        run(() => addFinding(id, { ...v, id: findingId, due: (v.due || null) as Due | null, severity, photoIds }), close)
      }}>
        <h3 className="text-lg">Нова констатация</h3>
        <Field id="n-scope" label="Помещение">
          <select id="n-scope" aria-describedby="n-scope-d" autoFocus className={inputClass} value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value })}>
            {scopes.map((s) => <option key={s.scope} value={s.scope}>{s.title}</option>)}
          </select>
        </Field>
        <Field id="n-title" label="Заглавие" error={errors?.title}>
          <input id="n-title" aria-describedby="n-title-d" aria-invalid={!!errors?.title} className={inputClass} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </Field>
        <Field id="n-obs" label="Какво видяхте" hint="Само видяното и измереното." error={errors?.observed}>
          <textarea id="n-obs" aria-describedby="n-obs-d" aria-invalid={!!errors?.observed} rows={4} className={inputClass} value={v.observed} onChange={(e) => setV({ ...v, observed: e.target.value })} />
        </Field>
        <LevelPicker name="n-sev" value={severity} levels={['red', 'yellow']} onChange={(s) => s !== 'info' && setSeverity(s)} />
        <AdviceFields id="n" value={v} onChange={(a) => setV({ ...v, ...a })} templates={templates} errors={errors} />
        <div className="space-y-1.5">
          <p className="font-semibold text-navy">Снимки</p>
          <PhotoPicker photos={photos} scope={v.scope} selected={photoIds} onChange={setPhotoIds} />
        </div>
        <Failed failure={failure} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>{pending ? 'Записваме…' : 'Добави'}</Button>
          <Button variant="quiet" onClick={close}>Отказ</Button>
        </div>
      </form>
    </Card>
  )
}

function SubmitPanel({ id, missing, noPhoto }: { id: string; missing: MissingItem[]; noPhoto: FindingView[] }) {
  const router = useRouter()
  const { pending, failure, run } = useRun()
  const [sync, setSync] = useState<SyncStatus>(SYNC_UNKNOWN)
  const keys = missing.map((m) => `${m.scope}|${m.questionKey}`)
  // The tick belongs to exactly this list; a longer list has to be confirmed again.
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const accepted = !keys.length || confirmed === keys.join()
  const wasBlocked = useRef(false)
  const onSync = useCallback((s: SyncStatus) => {
    setSync(s)
    // Answers that were waiting have just reached the server: show what they changed.
    if (s.clear && wasBlocked.current) router.refresh()
    wasBlocked.current = !s.clear && !s.loading
  }, [router])
  const rooms = [...new Set(missing.map((m) => m.scope))].map((scope) => ({ scope, items: missing.filter((m) => m.scope === scope) }))
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Предаване за проверка</h2>
      <SyncGate id={id} onChange={onSync} />
      {sync.message && <Notice tone={sync.loading ? 'info' : 'warn'}>{sync.message}</Notice>}
      {noPhoto.length > 0 && (
        <Notice tone="error">
          <p className="font-semibold">Червена констатация без снимка. Добавете снимка или напишете причина:</p>
          <ul>{noPhoto.map((f) => <li key={f.id}><a className="inline-flex min-h-12 items-center underline underline-offset-4" href={`#f-${f.id}`}>№ {f.number} {f.title}</a></li>)}</ul>
        </Notice>
      )}
      {missing.length > 0 ? (
        <div className="space-y-3">
          <p><b className="text-navy">Без отговор: {missing.length}.</b> Довършете ги във въпросника или потвърдете, че остават непроверени.</p>
          <ButtonLink variant="secondary" href={`/engineer/inspections/${id}`}>Към въпросника</ButtonLink>
          {rooms.map((r) => (
            <details key={r.scope} open={missing.length <= 10} className="group rounded-md border border-line">
              <summary className="flex min-h-12 items-center justify-between gap-2 px-3 font-semibold text-navy">{r.items[0]!.title} ({r.items.length})<span aria-hidden className="transition group-open:rotate-90">›</span></summary>
              <ul className="list-disc space-y-1 pb-3 pl-8 pr-3">{r.items.map((m) => <li key={m.questionKey}>{m.label}</li>)}</ul>
            </details>
          ))}
          <label className="flex min-h-12 cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-6 shrink-0 accent-navy" checked={accepted} onChange={(e) => setConfirmed(e.target.checked ? keys.join() : null)} />
            <span>Потвърждавам, че тези въпроси не са проверени. Докладът ще ги изпише като „не е проверено“.</span>
          </label>
        </div>
      ) : <Notice tone="ok">Всички въпроси имат отговор.</Notice>}
      <Failed failure={failure} />
      <Button className="w-full sm:w-auto" disabled={pending || !sync.clear || !accepted || noPhoto.length > 0} onClick={() => run(() => submit(id, keys))}>
        {pending ? 'Предаваме…' : 'Предай за проверка'}
      </Button>
      <p className="text-sm">След предаване огледът се заключва. Ако нещо липсва, проверяващият Ви го връща с бележка.</p>
    </Card>
  )
}
