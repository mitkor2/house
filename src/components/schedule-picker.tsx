import type { PreferredSlot } from '@/domain/schedule'
import { formatDate, formatDateTime, formatTime, sofiaDay, sofiaToday } from '@/domain/time'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { visitDuration, busySlots } from '@/server/scheduling/appointments'
import { getSetting } from '@/server/settings'
import { PickerForm } from './schedule-picker-form'
import { Notice } from './ui'

/** How far ahead a visit can be booked from the picker. */
const HORIZON_DAYS = 120

/** Engineer + hour picker embedded in the admin request screen. Server component. */
export async function SchedulePicker({ requestId }: { requestId: string }) {
  await requirePage('admin')
  const request = await db.request.findUnique({
    where: { id: requestId },
    select: {
      status: true, preferredSlots: true, asap: true, signingDeadline: true,
      client: { select: { email: true } },
      package: { select: { name: true, durationMin: true } },
      inspection: { select: { startedAt: true } },
      appointments: { orderBy: { sequence: 'desc' }, select: { id: true, status: true, startsAt: true, endsAt: true, engineer: { select: { id: true, name: true } } } },
    },
  })
  if (!request) return null
  const now = new Date()
  const today = sofiaToday(now)
  const from = sofiaDay(today).start
  const to = new Date(from.getTime() + HORIZON_DAYS * 86_400_000)
  const active = request.appointments.find((a) => a.status === 'active')
  const history = request.appointments.filter((a) => a.status !== 'active')
  const moving = request.status === 'scheduled'
  const open = !request.inspection?.startedAt && ['new', 'calling', 'no_answer', 'scheduled'].includes(request.status)

  const [engineers, busy, workingHours, travelMin, durationMin] = await Promise.all([
    db.user.findMany({ where: { active: true, roles: { some: { role: 'engineer' } } }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    busySlots(from, to), getSetting('workingHours'), getSetting('travelMinutes'), visitDuration(request.package?.durationMin),
  ])
  return (
    <section aria-label="Час и инженер" className="space-y-4">
      {active && (
        <div className="rounded-card border border-line bg-warm p-4 text-navy">
          <p className="text-lg font-bold">{formatDate(active.startsAt)}, {formatTime(active.startsAt)} до {formatTime(active.endsAt)}</p>
          <p>{active.engineer.name}</p>
        </div>
      )}
      {!open && !active && <p>За тази заявка няма потвърден час.</p>}
      {open && engineers.length === 0 && <Notice tone="warn">Няма активен инженер. Добавете го в „Настройки“, раздел „Хора и роли“.</Notice>}
      {open && engineers.length > 0 && (
        <PickerForm
          key={active?.id ?? 'new'}
          requestId={requestId}
          engineers={engineers}
          busy={busy.filter((b) => b.appointmentId !== active?.id)}
          workingHours={workingHours}
          durationMin={durationMin}
          travelMin={travelMin}
          packageName={request.package?.name ?? null}
          preferred={(request.preferredSlots as PreferredSlot[] | null) ?? []}
          asap={request.asap}
          deadline={request.signingDeadline?.toISOString().slice(0, 10) ?? null}
          today={today}
          lastDay={sofiaToday(to)}
          now={now}
          current={moving && active ? { engineerId: active.engineer.id } : null}
          byEmail={!!request.client.email}
        />
      )}
      {history.length > 0 && (
        <details>
          <summary className="min-h-12 py-3 font-semibold text-navy">Предишни часове ({history.length})</summary>
          <ul className="space-y-1">
            {history.map((a) => <li key={a.id}>{formatDateTime(a.startsAt)}, {a.engineer.name}: {a.status === 'moved' ? 'преместен' : 'отменен'}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}
