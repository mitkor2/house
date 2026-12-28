import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { StaffShell } from '@/components/staff-shell'
import { BackLink, Badge, ButtonLink, Card, Notice, StatusBadge } from '@/components/ui'
import { formatDate, formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { reportPage } from '@/server/pages/reports'
import { ActionButton, SendForm } from '../controls'
import { Downloads } from '../downloads'

export const metadata: Metadata = { title: 'Доклад' }

export default async function Page({ params }: { params: Promise<{ inspectionId: string }> }) {
  const user = await requirePage('admin')
  const i = await reportPage((await params).inspectionId)
  if (!i) notFound()
  const { request, report } = i
  const base = `/admin/reports/${i.id}`
  const newest = report?.versions[0]
  const isSent = request.status === 'sent' || request.status === 'closed'
  const now = new Date()
  return (
    <StaffShell user={user}>
      <BackLink href="/admin/reports">Към всички доклади</BackLink>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl sm:text-3xl">Доклад {request.number}</h1><StatusBadge status={request.status} />{i.overdue && <Badge tone="red">Просрочен</Badge>}
      </div>
      <div className="space-y-5">
        <Card className="space-y-1">
          <p>{[request.property.city, request.property.district, request.property.address].filter(Boolean).join(', ')}</p>
          <p>Клиент: {request.client.name}{request.client.email ? `, ${request.client.email}` : ', без имейл'}</p>
          <p>Инженер: {i.engineer.name}. Преглежда: {i.reviewer?.name ?? 'още няма'}.</p>
          {i.due && <p>Срок: {formatDate(i.due)}{report?.sentAt && `. Изпратен: ${formatDateTime(report.sentAt)}`}</p>}
          <div className="flex flex-wrap gap-3 pt-3">
            <ButtonLink href={`/admin/requests/${request.id}`} variant="secondary">Към заявката</ButtonLink>
          </div>
        </Card>

        {!isSent && request.status !== 'approved' && (
          <Card className="space-y-3">
            <h2 className="text-lg">Чернова</h2>
            <p>Докладът, както изглежда сега. Клиентът не го вижда, а на файла пише, че е чернова.</p>
            <div className="flex flex-wrap gap-3"><ButtonLink href={`${base}/preview`} variant="secondary" prefetch={false}>Преглед</ButtonLink><Downloads href={`${base}/draft`} word /></div>
          </Card>
        )}
        {request.status === 'approved' && (
          <Card className="space-y-3">
            <h2 className="text-lg">Изпращане</h2>
            {newest?.pdfReady ? <SendForm inspectionId={i.id} email={request.client.email} /> : (
              <><Notice>PDF файлът се прави. Обикновено отнема под минута.</Notice><ActionButton kind="retryPdf" id={i.id} done="Пуснато е отново.">Направи PDF отново</ActionButton></>
            )}
          </Card>
        )}
        {isSent && report && (
          <Card className="space-y-3"><h2 className="text-lg">Изпращане</h2><p>Клиентът получава нов имейл с нов личен линк. Старите линкове продължават да работят.</p><ActionButton kind="resend" id={report.id} done="Изпратено е отново.">Изпрати отново</ActionButton></Card>
        )}

        <Card>
          <h2 className="mb-2 text-lg">Версии</h2>
          {!report?.versions.length && <p>Още няма одобрена версия.</p>}
          <ul className="divide-y divide-line">
            {report?.versions.map((v) => (
              <li key={v.id} className="space-y-2 py-3">
                <p><strong className="text-navy">Версия {v.version}</strong>, {formatDateTime(v.createdAt)}, одобрил: {v.approvedBy ?? 'неизвестен'}</p>
                {v.reason && <p>Причина: {v.reason}</p>}
                <div className="flex flex-wrap gap-3">
                  <ButtonLink href={`${base}/v/${v.version}`} variant="secondary" prefetch={false} aria-label={`Преглед на версия ${v.version}`}>Преглед</ButtonLink>
                  <Downloads href={`${base}/v/${v.version}`} pdf={v.pdfReady} word of={`версия ${v.version}`} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {report && (
          <Card>
            <h2 className="mb-2 text-lg">Линкове към доклада</h2>
            {!report.links.length && <p>Още няма линкове.</p>}
            <ul className="divide-y divide-line">
              {report.links.map((l) => {
                const expired = !!l.expiresAt && l.expiresAt <= now
                const what = `${l.kind === 'client' ? 'Личен линк на клиента' : `Споделен от клиента${l.label ? `: ${l.label}` : ''}`}`
                return (
                  <li key={l.id} className="space-y-2 py-3">
                    <p className="break-words"><strong className="text-navy">{what}</strong></p>
                    <p className="text-sm">Създаден {formatDate(l.createdAt)}. {l.openedAt ? `Отворен ${formatDateTime(l.openedAt)}.` : 'Не е отварян.'} {l.revokedAt ? `Спрян ${formatDate(l.revokedAt)}.` : l.expiresAt && `${expired ? 'Изтекъл' : 'Важи до'} ${formatDate(l.expiresAt)}.`}</p>
                    {!l.revokedAt && <div className="flex flex-wrap gap-3"><ActionButton kind="extend" id={l.id} done="Срокът е удължен.">Удължи срока</ActionButton><ActionButton kind="revoke" id={l.id} done="Спрян е." confirm="Линкът спира веднага и не може да се върне.">Спри</ActionButton></div>}
                  </li>
                )
              })}
            </ul>
          </Card>
        )}
      </div>
    </StaffShell>
  )
}
