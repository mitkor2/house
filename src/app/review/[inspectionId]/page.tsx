import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { Dismissed } from '@/components/findings/finding-card'
import { Thumbs } from '@/components/findings/photo'
import { PlanBoard } from '@/components/findings/plan-board'
import { StaffShell } from '@/components/staff-shell'
import { BackLink, Badge, ButtonLink, Card, cx, Notice, StatusBadge } from '@/components/ui'
import { PROPERTY_LABEL, STAGE_LABEL } from '@/domain/labels'
import { formatDateTime } from '@/domain/time'
import { formatArea } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { AppError } from '@/server/errors'
import type { PhotoView, ScopeView } from '@/server/findings/view'
import { reviewPage } from '@/server/pages/review'
import { assertCanOpenReview } from '@/server/review'
import { Downloads } from '../../admin/reports/downloads'
import { Decision, Reopen, ReviewFindings, StartReview, SummaryForm } from './panels'

export const metadata: Metadata = { title: 'Проверка' }

export default async function Page({ params }: PageProps<'/review/[inspectionId]'>) {
  const user = await requirePage('admin')
  const { inspectionId: id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  await assertCanOpenReview(user, id).catch((e: unknown) => { if (e instanceof AppError && e.status === 404) notFound(); throw e })
  const { view, templates, blockers } = await reviewPage(id)
  const { status, property: p } = view
  const editable = status === 'in_review' && view.reviewerId === user.id
  const active = view.findings.filter((f) => f.active)
  const defects = active.filter((f) => f.number !== null)
  const notes = active.filter((f) => f.number === null)
  const dismissed = view.findings.filter((f) => f.dismissedReason)
  const list = (findings: typeof active) => <ReviewFindings id={id} findings={findings} photos={view.photos} templates={templates} editable={editable} />
  const facts = [p.type && PROPERTY_LABEL[p.type], STAGE_LABEL[view.stage], p.areaDm2 && formatArea(p.areaDm2), [p.city, p.district, p.address].filter(Boolean).join(', ')].filter(Boolean)
  const version = view.report?.versions[0]?.version
  const approved = status === 'approved' || status === 'sent' || status === 'closed'
  return (
    <StaffShell user={user} wide>
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <BackLink href="/admin/reports">Към докладите</BackLink>
            <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl sm:text-3xl">Проверка {view.number}</h1><StatusBadge status={status} />{version && <Badge>Версия {version}</Badge>}</div>
            <p>{facts.join(', ')}</p>
            <p>Инженер: {view.engineer.name}.{view.submittedAt && ` Предаден на ${formatDateTime(view.submittedAt)}.`}{view.report?.dueAt && ` Срок: ${formatDateTime(view.report.dueAt)}.`}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink variant="secondary" href={approved ? `/admin/reports/${id}/v/${version}` : `/admin/reports/${id}/preview`} prefetch={false}>{approved ? 'Виж доклада' : 'Виж черновата'}</ButtonLink>
            {!approved && <Downloads href={`/admin/reports/${id}/draft`} />}
          </div>
        </header>
        {status === 'submitted' && <StartReview id={id} label="Започни проверката" text="Огледът чака проверка. Когато я започнете, другите админи виждат, че я водите Вие." />}
        {status === 'in_review' && !editable && <StartReview id={id} label="Поеми проверката" text={`Проверката се води от ${view.reviewer?.name ?? 'друг човек'}. Ако я поемете, обобщението трябва да се потвърди отново.`} />}
        {status === 'returned' && <Notice tone="warn"><b>Върнат на инженера:</b> {view.returnNote}</Notice>}
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-8">
            <section className="space-y-4">
              <h2 className="text-xl">Констатации ({defects.length})</h2>
              {defects.length ? list(defects) : <Card>Няма червени и жълти констатации.</Card>}
            </section>
            {notes.length > 0 && <section className="space-y-4"><h2 className="text-xl">Само за информация ({notes.length})</h2>{list(notes)}</section>}
            {dismissed.length > 0 && <Dismissed list={dismissed} />}
          </div>
          <section className="min-w-0 space-y-4 lg:row-span-2">
            <h2 className="text-xl">Отговори и снимки</h2>
            <Answers scopes={view.scopes} photos={view.photos} />
            {view.plan && <PlanBoard plan={view.plan} findings={active} />}
          </section>
          <div className="min-w-0 space-y-6">
            {editable && <SummaryForm key={view.summary ?? ''} id={id} saved={view.summary ?? ''} confirmed={view.summaryConfirmedAt !== null} />}
            {editable && <Decision id={id} blockers={blockers} />}
            {approved && <Reopen id={id} />}
          </div>
        </div>
      </div>
    </StaffShell>
  )
}

function Answers({ scopes, photos }: { scopes: ScopeView[]; photos: PhotoView[] }) {
  const byId = new Map(photos.map((p) => [p.id, p]))
  const used = new Set(scopes.flatMap((s) => s.groups.flatMap((g) => g.items.flatMap((i) => i.photoIds))))
  return scopes.map((s) => {
    const items = s.groups.flatMap((g) => g.items)
    const open = items.filter((i) => !i.answered).length
    const loose = photos.filter((p) => p.scope === s.scope && !used.has(p.id))
    return (
      <details key={s.scope} className="group rounded-card border border-line bg-white shadow-card">
        <summary className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2 font-semibold text-navy">{s.title}<span className="text-sm font-normal text-ink">{items.length - open} от {items.length} отговора <span aria-hidden className="ml-2 inline-block font-semibold transition group-open:rotate-90">›</span></span></summary>
        <div className="space-y-5 border-t border-line p-4">
          {s.groups.map((g) => (
            <section key={g.key}>
              <h3 className="mb-1">{g.title}</h3>
              <ul className="divide-y divide-line">
                {g.items.map((i) => (
                  <li key={i.key} className="space-y-1 py-2 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap justify-between gap-x-4">
                      <span className="min-w-0 flex-1 basis-48">{i.label}{i.internal && <Badge className="ml-2">Вътрешно</Badge>}</span>
                      <span className={cx('whitespace-pre-line font-semibold', i.answered && !i.notChecked ? 'text-navy' : 'text-sand-dark')}>{i.answer}</span>
                    </div>
                    {i.note && <p className="rounded bg-warm px-2 py-1 text-sm"><b className="text-navy">Вътрешна бележка:</b> {i.note}</p>}
                    <Thumbs photos={i.photoIds.map((id) => byId.get(id)!)} label={i.label} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {loose.length > 0 && <section><h3 className="mb-2">Други снимки</h3><Thumbs photos={loose} label={s.title} /></section>}
        </div>
      </details>
    )
  })
}
