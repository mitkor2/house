import type { Metadata } from 'next'
import Link from 'next/link'
import { Badge, Card } from '@/components/ui'
import { ROLE_LABEL } from '@/domain/labels'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { ActionForm } from '../action-form'
import { createPersonAction } from '../actions'
import { PersonFields } from './fields'

export const metadata: Metadata = { title: 'Хора и роли' }

export default async function Page() {
  await requirePage('admin')
  const people = await db.user.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }], select: { id: true, name: true, email: true, active: true, totpEnabledAt: true, roles: { select: { role: true } } } })
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Хора и роли</h1>
      <ul className="overflow-hidden rounded-card border border-line bg-white">
        {people.map((p) => (
          <li key={p.id} className="border-b border-line last:border-b-0">
            <Link href={`/admin/settings/people/${p.id}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 hover:bg-warm">
              <span className="min-w-0"><span className="block font-semibold text-navy">{p.name}</span><span className="block break-all">{p.email}</span></span>
              <span className="flex flex-wrap gap-2">
                {!p.active && <Badge className="!bg-sev-red !text-white">Спрян</Badge>}
                {p.roles.map((r) => <Badge key={r.role}>{ROLE_LABEL[r.role]}</Badge>)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Card>
        <h2 className="mb-4 text-lg">Нов човек</h2>
        <ActionForm action={createPersonAction} submit="Създай профил" resetOnSuccess><PersonFields /></ActionForm>
      </Card>
    </div>
  )
}
