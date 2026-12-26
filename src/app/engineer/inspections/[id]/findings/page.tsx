import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { StaffShell } from '@/components/staff-shell'
import { Badge, ButtonLink, Card, Notice } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { AppError } from '@/server/errors'
import { recalculateFindings } from '@/server/findings'
import { ENGINEER_EDITS, engineerEdits, ownInspection } from '@/server/findings/access'
import { loadInspectionView, loadTemplates } from '@/server/findings/view'
import { missingAnswers } from '@/server/inspections/submit'
import { FindingsScreen } from './screen'

export const metadata: Metadata = { title: 'Констатации' }

export default async function Page({ params }: PageProps<'/engineer/inspections/[id]/findings'>) {
  const user = await requirePage('engineer')
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const own = await ownInspection(user, id).catch((e: unknown) => { if (e instanceof AppError && e.status === 404) notFound(); throw e })
  const editable = ENGINEER_EDITS.includes(own.request.status)
  const ready = own.setupConfirmedAt !== null
  // Suggestions always match the answers the server has now. Idempotent, writes only what changed.
  if (editable && ready)
    await db.$transaction(async (tx) => { await engineerEdits(tx, user, id); await recalculateFindings(tx, id) }, { timeout: 20_000 })
      .catch((e: unknown) => { if (!(e instanceof AppError && e.code === 'wrong_state')) throw e })
  const [view, templates, missing] = await Promise.all([loadInspectionView(id), loadTemplates(), editable && ready ? missingAnswers(id) : []])
  const place = [view.property.city, view.property.district, view.property.address].filter(Boolean).join(', ')
  return (
    <StaffShell user={user}>
      <div className="space-y-6">
        <header className="space-y-2">
          <Link href={editable ? `/engineer/inspections/${id}` : '/engineer'} className="inline-flex min-h-12 items-center text-navy underline underline-offset-4">{editable ? 'Към въпросника' : 'Към моите огледи'}</Link>
          <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl sm:text-3xl">Констатации</h1><Badge>{STATUS_LABEL[view.status]}</Badge></div>
          <p>{view.number}, {place}</p>
        </header>
        {view.status === 'returned' && view.returnNote && <Notice tone="warn"><b>Върнат от проверяващия:</b> {view.returnNote}</Notice>}
        {editable && !ready ? (
          <Card className="space-y-4"><p>Първо потвърдете настройката на огледа: вид имот, строителство и помещения.</p><ButtonLink href={`/engineer/inspections/${id}`}>Към настройката</ButtonLink></Card>
        ) : (
          <>
            {!editable && <Notice>Огледът е предаден. Тук само виждате констатациите.</Notice>}
            <FindingsScreen id={id} editable={editable} findings={view.findings} photos={view.photos} plan={view.plan} templates={templates} scopes={view.scopes.map(({ scope, title }) => ({ scope, title }))} missing={missing} />
          </>
        )}
      </div>
    </StaffShell>
  )
}
