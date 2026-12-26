'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DateTime } from 'luxon'
import { DAY_PART_LABEL } from '@/domain/labels'
import { dayPart, daySlots, isWithinWorkingHours, overlaps, visitEnd, visitStart, type PreferredSlot, type WorkingHours } from '@/domain/schedule'
import { formatTime, sofiaToday, ZONE } from '@/domain/time'
import { confirmVisit } from '@/server/scheduling/actions'
import type { BusySlot } from '@/server/scheduling/appointments'
import { Button, cx, Field, inputClass, Notice } from './ui'

type Props = {
  requestId: string
  engineers: { id: string; name: string }[]
  busy: BusySlot[]
  workingHours: WorkingHours
  durationMin: number
  travelMin: number
  packageName: string | null
  preferred: PreferredSlot[]
  asap: boolean
  deadline: string | null
  today: string
  lastDay: string
  now: Date
  /** Set when a confirmed visit is being moved. */
  current: { engineerId: string } | null
  byEmail: boolean
}
const STRIP_DAYS = 21
const day = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).setLocale('bg')

export function PickerForm(p: Props) {
  const [open, setOpen] = useState(!p.current)
  const upcoming = p.preferred.filter((s) => s.date >= p.today)
  const [engineerId, setEngineer] = useState(p.current?.engineerId ?? (p.engineers.length === 1 ? p.engineers[0]!.id : ''))
  const [date, setDate] = useState(() => upcoming[0]?.date ?? firstWorkingDay(p))
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const [outside, setOutside] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  const busy = useMemo(() => p.busy.filter((b) => b.engineerId === engineerId), [p.busy, engineerId])
  const days = useMemo(() => Array.from({ length: STRIP_DAYS }, (_, i) => day(p.today).plus({ days: i }).toISODate()!), [p.today])
  const slots = useMemo(() => (engineerId && date ? daySlots({ ...p, date, busy }) : []), [p, date, engineerId, busy])
  const wanted = new Set(upcoming.filter((s) => s.date === date).map((s) => s.part))
  const dayBusy = busy.filter((b) => sofiaToday(new Date(b.startsAt)) === date)

  const startsAt = date && time ? visitStart(date, time) : null
  const endsAt = startsAt && visitEnd(startsAt, p.durationMin)
  const isOutside = !!startsAt && !!endsAt && !isWithinWorkingHours(startsAt, endsAt, p.workingHours)
  const problem = !startsAt ? (time ? 'Няма такъв час на този ден.' : null)
    : startsAt <= p.now ? 'Този час вече е минал.'
    : busy.some((b) => overlaps({ startsAt, blockedUntil: visitEnd(startsAt, p.durationMin + p.travelMin) }, b)) ? 'Инженерът е зает по това време (с включено време за път).' : null
  const ready = !!engineerId && !!startsAt && !problem && (!isOutside || outside)
  const pick = (d: string) => { setDate(d); setTime(''); setError(null) }

  function submit() {
    setError(null)
    start(async () => {
      try {
        const r = await confirmVisit({ requestId: p.requestId, engineerId, date, time, note, allowOutsideHours: isOutside && outside })
        if (r.ok) return
        setError(r.error)
        // Somebody else may have taken the hour: show the calendar as it is now.
        router.refresh()
      } catch {
        setError('Няма връзка със сървъра. Опитайте отново.')
      }
    })
  }
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Премести огледа</Button>

  return (
    <div className="space-y-6">
      <p>{p.packageName ? `Пакет ${p.packageName}` : 'Пакетът не е избран, планираме като за Детайлна'}: {p.durationMin} мин оглед и {p.travelMin} мин път след него.</p>
      {(upcoming.length > 0 || p.asap || p.deadline) && (
        <div className="space-y-2">
          <p className="font-semibold text-navy">Клиентът предпочита</p>
          <div className="flex flex-wrap gap-2">
            {p.asap && <span className="rounded-md bg-warm-2 px-3 py-2 font-semibold text-navy">Възможно най-скоро</span>}
            {upcoming.map((s) => (
              <button key={s.date + s.part} type="button" onClick={() => pick(s.date)} className="min-h-12 rounded-md border-2 border-sand bg-white px-3 font-semibold text-navy hover:bg-warm">
                {day(s.date).toFormat('ccc, d.MM')}, {DAY_PART_LABEL[s.part].toLowerCase()}
              </button>
            ))}
          </div>
          {p.deadline && <p>Срок за подписване: <strong className="text-navy">{day(p.deadline).toFormat('dd.MM.yyyy')}</strong></p>}
        </div>
      )}

      <fieldset>
        <legend className="mb-2 font-semibold text-navy">Инженер</legend>
        <div className="flex flex-wrap gap-2">
          {p.engineers.map((e) => (
            <label key={e.id} className={cx('flex min-h-12 cursor-pointer items-center gap-2 rounded-md border px-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-sand', e.id === engineerId ? 'border-navy bg-navy text-white' : 'border-[#8a93a0] bg-white text-navy')}>
              <input type="radio" name={`engineer-${p.requestId}`} value={e.id} checked={e.id === engineerId} onChange={() => { setEngineer(e.id); setError(null) }} className="sr-only" />
              {e.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-3">
        <p id="day-label" className="font-semibold text-navy">Ден</p>
        <div role="group" aria-labelledby="day-label" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
          {days.map((d) => {
            const x = day(d)
            const off = !p.workingHours.days.includes(x.weekday)
            const liked = upcoming.some((s) => s.date === d)
            const n = busy.filter((b) => sofiaToday(new Date(b.startsAt)) === d).length
            const tag = liked ? 'удобен' : off ? 'почивен' : n ? `огледи: ${n}` : ''
            return (
              <button key={d} type="button" aria-pressed={d === date} onClick={() => pick(d)}
                className={cx('relative flex min-h-20 w-18 shrink-0 flex-col items-center justify-center rounded-md border px-1 py-1', d === date ? 'border-navy bg-navy text-white' : liked ? 'border-2 border-sand bg-warm text-navy' : off ? 'border-line bg-warm-2 text-ink' : 'border-[#8a93a0] bg-white text-navy')}>
                <span className="text-sm">{x.toFormat('ccc')}</span>
                <span className="text-lg font-bold leading-tight">{x.toFormat('d.MM')}</span>
                <span className="text-xs">{tag || ' '}</span>
                <span className="sr-only">, {x.toFormat('cccc, d MMMM')}{liked && ', предпочитан от клиента'}{liked && off && ', почивен'}{n > 0 && (liked || off) && `, огледи: ${n}`}</span>
              </button>
            )
          })}
        </div>
        <div className="max-w-56"><Field id={`date-${p.requestId}`} label="Друга дата"><input id={`date-${p.requestId}`} type="date" min={p.today} max={p.lastDay} value={date} onChange={(e) => pick(e.target.value)} className={inputClass} /></Field></div>
      </div>

      <div className="space-y-3">
        <p className="font-semibold text-navy">Начален час{date ? `, ${day(date).toFormat('cccc, d MMMM')}` : ''}</p>
        {!engineerId && <p>Първо изберете инженер.</p>}
        {engineerId && dayBusy.length > 0 && (
          <ul className="space-y-1 border-l-4 border-line pl-3 text-sm">
            {dayBusy.map((b) => <li key={b.appointmentId}>Зает {formatTime(new Date(b.startsAt))} до {formatTime(new Date(b.endsAt))}, с път до {formatTime(new Date(b.blockedUntil))} ({b.requestNumber}{b.district ? `, ${b.district}` : ''})</li>)}
          </ul>
        )}
        {engineerId && slots.length === 0 && date && <p>Този ден е почивен. Ако все пак ще има оглед, въведете час по-долу.</p>}
        {slots.length > 0 && slots.every((s) => s.state !== 'free') && <p>Няма свободен час за този ден.</p>}
        {(['morning', 'noon', 'afternoon'] as const).map((part) => {
          const list = slots.filter((s) => s.part === part && s.state !== 'past')
          if (!list.length) return null
          return (
            <div key={part} role="group" aria-label={DAY_PART_LABEL[part]} className={cx('rounded-md p-2', wanted.has(part) && 'border-2 border-sand bg-warm')}>
              <p className="mb-2 text-sm font-semibold text-navy">{DAY_PART_LABEL[part]}{wanted.has(part) && ': удобно за клиента'}</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {list.map((s) => (
                  <button key={s.time} type="button" disabled={s.state === 'busy'} aria-pressed={s.time === time} onClick={() => { setTime(s.time); setError(null) }}
                    className={cx('min-h-12 rounded-md border font-semibold', s.time === time ? 'border-navy bg-navy text-white' : s.state === 'busy' ? 'cursor-not-allowed border-line bg-warm-2 font-normal text-ink' : 'border-[#8a93a0] bg-white text-navy hover:bg-warm')}>
                    {s.state === 'busy' ? <><s aria-hidden>{s.time}</s><span className="block text-xs">зает</span><span className="sr-only">{s.time}</span></> : s.time}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        <div className="max-w-56"><Field id={`time-${p.requestId}`} label="Друг час"><input id={`time-${p.requestId}`} type="time" value={time} onChange={(e) => { setTime(e.target.value); setError(null) }} className={inputClass} /></Field></div>
        {isOutside && !problem && (
          <label className="flex min-h-12 items-center gap-3">
            <input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} className="size-6 shrink-0 accent-navy" />
            Огледът е извън работното време ({p.workingHours.from} до {p.workingHours.to}). Потвърждавам.
          </label>
        )}
      </div>

      <Field id={`note-${p.requestId}`} label={p.current ? 'Причина за преместването' : 'Бележка към часа'} optional hint="Остава в историята на заявката. Клиентът не я вижда.">
        <textarea id={`note-${p.requestId}`} aria-describedby={`note-${p.requestId}-d`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </Field>

      {problem && <Notice tone="warn">{problem}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {ready && startsAt && endsAt && (
        <Notice><p className="first-letter:uppercase">
          {day(date).toFormat('cccc, d MMMM')}, {formatTime(startsAt)} до {formatTime(endsAt)}. {p.engineers.find((e) => e.id === engineerId)?.name}.
          {wanted.size > 0 && !wanted.has(dayPart(time)) && ' Клиентът предпочита друга част от деня.'}
          {p.deadline && date > p.deadline && ' След срока за подписване.'}
          {p.byEmail ? ' Клиентът ще получи имейл с файл за календара.' : ' Клиентът няма имейл и ще получи SMS.'}
        </p></Notice>
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={submit} disabled={!ready || pending} className="w-full sm:w-auto">{pending ? 'Записваме…' : p.current ? 'Потвърди новия час' : 'Потвърди часа'}</Button>
        {p.current && <Button variant="quiet" onClick={() => setOpen(false)}>Без промяна</Button>}
      </div>
    </div>
  )
}
/** The first working day that still has an hour left. */
function firstWorkingDay(p: Props) {
  for (let i = 0; i < 14; i++) {
    const d = day(p.today).plus({ days: i }).toISODate()!
    if (daySlots({ ...p, date: d, busy: [] }).some((s) => s.state === 'free')) return d
  }
  return p.today
}
