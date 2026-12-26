import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { StaffShell } from '@/components/staff-shell'
import { Badge, buttonClass, ButtonLink, Card, Notice } from '@/components/ui'
import { STATUS_LABEL } from '@/domain/labels'
import { formatDate, formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { reportDetail } from '@/server/report/admin'
import { ActionButton, SendForm } from '../controls'

export const metadata: Metadata = { title: 'Доклад' }

export default async function Page({ params }: { params: Promise<{ inspectionId: string }> }) {
  const user = await requirePage('admin')
  const i = await reportDetail((await params).inspectionId)
  if (!i) notFound()
  const { request, report } = i
  const base = `/admin/reports/${i.id}`
  const newest = report?.versions[0]
  const isSent = request.status === 'sent' || request.status === 'closed'
  const now = new Date()
  return (
    <StaffShell user={user}>
      <Link href="/admin/reports" className="inline-flex min-h-11 items-center text-navy underline underline-offset-4">Всички доклади</Link>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl">Доклад {request.number}</h1><Badge>{STATUS_LABEL[request.status]}</Badge>{i.overdue && <Badge className="!bg-sev-red !text-white">Просрочен</Badge>}
      </div>
      <div className="space-y-5">
        <Card className="space-y-1">
          <p>{[request.property.city, request.property.district, request.property.address].filter(Boolean).join(', ')}</p>
          <p>Клиент: {request.client.name}{request.client.email ? `, ${request.client.email}` : ', без имейл'}</p>
          <p>Инженер: {i.engineer.name}. Проверяващ: {i.reviewer?.name ?? 'още няма'}.</p>
          {i.due && <p>Срок: {formatDate(i.due)}{report?.sentAt && `. Изпратен: ${formatDateTime(report.sentAt)}`}</p>}
          <div className="flex flex-wrap gap-3 pt-3">
            <ButtonLink href={`/admin/requests/${request.id}`} variant="secondary">Към заявката</ButtonLink>
            {!isSent && request.status !== 'approved' && <ButtonLink href={`${base}/preview`} variant="secondary">Вижте черновата</ButtonLink>}
          </div>
        </Card>

        {request.status === 'approved' && (
          <Card className="space-y-3">
            <h2 className="text-lg">Изпращане</h2>
            {newest?.pdfKey ? <SendForm inspectionId={i.id} email={request.client.email} /> : (
              <><Notice>PDF файлът се прави. Обикновено отнема под минута.</Notice><ActionButton kind="retryPdf" id={i.id} done="Пуснато е отново.">Направете PDF отново</ActionButton></>
            )}
          </Card>
        )}
        {isSent && report && (
          <Card className="space-y-3"><h2 className="text-lg">Изпращане</h2><p>Клиентът получава нов имейл с нова лична връзка. Старите връзки продължават да работят.</p><ActionButton kind="resend" id={report.id} done="Изпратено е отново.">Изпратете отново</ActionButton></Card>
        )}

        <Card>
          <h2 className="mb-2 text-lg">Версии</h2>
          {!report?.versions.length && <p>Още няма одобрена версия.</p>}
          <ul className="divide-y divide-line">
            {report?.versions.map((v) => (
              <li key={v.id} className="space-y-2 py-3">
                <p><strong className="text-navy">Версия {v.version}</strong>, {formatDateTime(v.createdAt)}, одобрил: {i.approver.get(v.approvedById) ?? 'неизвестен'}</p>
                {v.reason && <p>Причина: {v.reason}</p>}
                <div className="flex flex-wrap gap-3">
                  {v.pdfKey ? <a className={buttonClass('secondary')} href={`${base}/v/${v.version}/pdf`}>PDF</a> : <span className="self-center text-sm">PDF още няма</span>}
                  <a className={buttonClass('secondary')} href={`${base}/v/${v.version}/docx`}>Word</a>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {report && (
          <Card>
            <h2 className="mb-2 text-lg">Връзки към доклада</h2>
            {!report.links.length && <p>Още няма връзки.</p>}
            <ul className="divide-y divide-line">
              {report.links.map((l) => {
                const expired = !!l.expiresAt && l.expiresAt <= now
                const what = `${l.kind === 'client' ? 'Лична връзка на клиента' : `Споделена от клиента${l.label ? `: ${l.label}` : ''}`}`
                return (
                  <li key={l.id} className="space-y-2 py-3">
                    <p className="break-words"><strong className="text-navy">{what}</strong></p>
                    <p className="text-sm">Създадена {formatDate(l.createdAt)}. {l.openedAt ? `Отворена ${formatDateTime(l.openedAt)}.` : 'Не е отваряна.'} {l.revokedAt ? `Спряна ${formatDate(l.revokedAt)}.` : l.expiresAt && `${expired ? 'Изтекла' : 'Важи до'} ${formatDate(l.expiresAt)}.`}</p>
                    {!l.revokedAt && <div className="flex flex-wrap gap-3"><ActionButton kind="extend" id={l.id} done="Срокът е удължен.">Удължете срока</ActionButton><ActionButton kind="revoke" id={l.id} done="Спряна е." confirm="Връзката спира веднага и не може да се върне.">Спрете</ActionButton></div>}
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
