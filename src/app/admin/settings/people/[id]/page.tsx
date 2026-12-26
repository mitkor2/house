import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { Card, Notice } from '@/components/ui'
import { formatPhone } from '@/domain/phone'
import { formatScaled } from '@/domain/units'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { ActionForm } from '../../action-form'
import { resetPasswordAction, resetSecondFactorAction, setActiveAction, updatePersonAction } from '../../actions'
import { PersonFields } from '../fields'

export const metadata: Metadata = { title: 'Профил' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePage('admin')
  const { id } = await params
  const p = z.uuid().safeParse(id).success ? await db.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, email: true, phone: true, active: true, feeCents: true, totpEnabledAt: true, roles: { select: { role: true } },
      _count: { select: { appointments: { where: { status: 'active', startsAt: { gt: new Date() } } } } },
    },
  }) : null
  if (!p) notFound()
  return (
    <div className="space-y-6">
      <Link href="/admin/settings/people" className="inline-flex min-h-12 items-center text-navy underline underline-offset-4">Към всички хора</Link>
      <h1 className="text-2xl sm:text-3xl">{p.name}</h1>
      {!p.active && <Notice tone="warn">Профилът е спрян. Човекът не може да влезе.</Notice>}
      {p._count.appointments > 0 && <Notice>Предстоящи огледи: {p._count.appointments}. Преди да спрете профила, прехвърлете ги на друг инженер.</Notice>}
      <Card>
        <ActionForm action={updatePersonAction.bind(null, p.id)}>
          <PersonFields value={{ name: p.name, email: p.email, phone: p.phone ? formatPhone(p.phone) : '', fee: p.feeCents === null ? '' : formatScaled(p.feeCents, 2), roles: p.roles.map((r) => r.role) }} />
          <p className="text-sm">При смяна на роля човекът излиза от всички устройства.</p>
        </ActionForm>
      </Card>
      <Card className="space-y-6">
        <h2 className="text-lg">Достъп</h2>
        <ActionForm action={resetPasswordAction.bind(null, p.id)} submit="Нова временна парола" variant="secondary" confirm="Старата парола спира да важи и човекът излиза от всички устройства. Продължавате ли?" />
        <div className="border-t border-line pt-6">
          <p className="mb-3">Двуфакторна защита: <strong className="text-navy">{p.totpEnabledAt ? 'включена' : 'не е настроена'}</strong></p>
          {p.totpEnabledAt && <ActionForm action={resetSecondFactorAction.bind(null, p.id)} submit="Нулирай втората стъпка" variant="secondary" confirm="Направете го само ако човекът е загубил телефона си. Продължавате ли?" />}
        </div>
        <div className="border-t border-line pt-6">
          {p.active
            ? <ActionForm action={setActiveAction.bind(null, p.id, false)} submit="Спри профила" variant="danger" confirm={p.id === me.id ? 'Това е Вашият профил. Ще излезете веднага. Продължавате ли?' : 'Човекът излиза веднага и не може да влезе. Продължавате ли?'} />
            : <ActionForm action={setActiveAction.bind(null, p.id, true)} submit="Пусни профила отново" variant="secondary" />}
        </div>
      </Card>
    </div>
  )
}
