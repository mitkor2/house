import type { Metadata } from 'next'
import Link from 'next/link'
import { Badge, ButtonLink, Card, Notice } from '@/components/ui'
import { formatDateTime } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { checklistVersions } from '@/server/pages/settings'
import { ActionForm } from '../action-form'
import { openDraftAction } from '../actions'

export const metadata: Metadata = { title: 'Въпросник' }

export default async function Page() {
  await requirePage('admin')
  const { versions, waiting, rules } = await checklistVersions()
  const current = versions.find((v) => v.publishedAt)
  const draft = versions.find((v) => !v.publishedAt)
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Въпросник</h1>
      <p>Публикувана версия не се променя. Правите чернова, редактирате я и я публикувате. Започнатите огледи пазят своята версия.</p>
      <Card>
        <h2 className="text-lg">{draft ? 'Имате чернова' : 'Редакция'}</h2>
        {draft ? (
          <><p className="mb-4 mt-1">Още не се ползва в огледи.</p><ButtonLink href={`/admin/settings/checklist/${draft.id}`}>Продължи черновата</ButtonLink></>
        ) : <ActionForm action={openDraftAction} submit="Направи чернова" className="mt-4" />}
      </Card>
      {(waiting > 0 || rules > 0) && <Notice tone="warn">Сега в употреба: {waiting} неща чакат одобрение, {rules} норми чакат потвърждение от инженер.</Notice>}
      <h2 className="text-lg">Версии</h2>
      <ul className="overflow-hidden rounded-card border border-line bg-white shadow-card">
        {versions.map((v) => (
          <li key={v.id} className="border-b border-line last:border-b-0">
            <Link href={`/admin/settings/checklist/${v.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-warm">
              <span><span className="block font-semibold text-navy">{v.publishedAt ? `Версия ${v.version}: ${v.label}` : 'Чернова'}</span>{v.publishedAt ? `Публикувана ${formatDateTime(v.publishedAt)}. Огледи: ${v.inspections}.` : `Създадена ${formatDateTime(v.createdAt)}.`}</span>
              {v.id === current?.id && <Badge>В употреба</Badge>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
