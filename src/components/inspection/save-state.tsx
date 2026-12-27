'use client'
import { useState } from 'react'
import type { Conflict } from '@/client/inspection/types'
import { Button, cx } from '@/components/ui'
import { formatAnswer } from '@/domain/checklist/format'
import { formatDateTime } from '@/domain/time'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { Sheet } from './sheet'

export function SaveIndicator() {
  const { state: { save, online }, actions, run } = useCtx()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const retry = async () => { setBusy(true); await run(actions.retrySync()); setBusy(false); setOpen(false) }
  const text = save.kind === 'saved' ? 'Записано' : save.kind === 'waiting' ? `Чака връзка (${save.count})` : 'Грешка'
  return (
    <>
      <button
        type="button" aria-live="polite" onClick={() => setOpen(true)} data-testid="save-state"
        className={cx('flex min-h-12 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold', save.kind === 'error' && 'bg-sev-red')}
      >
        <span aria-hidden className={cx('size-2.5 rounded-full', save.kind === 'saved' ? 'bg-[#7fc49f]' : save.kind === 'waiting' ? 'bg-sev-yellow' : 'bg-white')} />{text}
      </button>
      {open && (
        <Sheet title={text} onClose={() => setOpen(false)} footer={save.kind === 'saved' ? undefined : <Button className="w-full" disabled={busy} onClick={() => void retry()}>Опитай отново</Button>}>
          {save.kind === 'saved' && <p>Всичко е записано и изпратено.</p>}
          {save.kind === 'waiting' && <p>{save.count === 1 ? 'Една промяна е записана' : `${save.count} промени са записани`} на това устройство и ще се {save.count === 1 ? 'изпрати' : 'изпратят'} сами. {online ? 'Има връзка, изпращането продължава.' : 'В момента няма връзка. Може да продължите работа.'}</p>}
          {save.kind === 'error' && <><p className="text-navy">{save.message}</p><p>Данните са запазени на това устройство ({save.count}). Не изчиствайте браузъра, докато не се изпратят.</p></>}
        </Sheet>
      )}
    </>
  )
}

/** Two devices answered the same question. A person chooses; nothing is overwritten silently. */
export function ConflictNotice() {
  const { state } = useCtx()
  const [open, setOpen] = useState(false)
  const n = state.conflicts.length
  if (!n) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-12 w-full items-center gap-3 border-l-4 border-sev-red bg-red-soft px-4 py-2 text-left font-semibold text-navy">
        <span className="flex-1">{n === 1 ? 'Един въпрос има различен отговор' : `${n} въпроса имат различен отговор`} от друго устройство. Изберете верния.</span><Icon name="next" />
      </button>
      {open && <Sheet title="Различни отговори" onClose={() => setOpen(false)}>{state.conflicts.map((c) => <ConflictCard key={c.id} conflict={c} />)}</Sheet>}
    </>
  )
}
function ConflictCard({ conflict: c }: { conflict: Conflict }) {
  const { state, actions, run } = useCtx()
  const [busy, setBusy] = useState(false)
  const item = [...state.checklist.general.flatMap((s) => s.items), ...Object.values(state.checklist.blocks).flatMap((b) => b.items)].find((i) => i.key === c.questionKey)
  const where = c.scope === 'general' ? 'Общо за имота' : (state.rooms.find((r) => r.id === c.scope)?.name ?? 'Махнато помещение')
  const keep = async (which: 'mine' | 'theirs') => { setBusy(true); await run(actions.resolveConflict(c.id, which)); setBusy(false) }
  const side = (which: 'mine' | 'theirs', title: string, v: { value: Conflict['mine']['value']; note: string | null }) => (
    <div className="flex flex-col gap-2 rounded-md bg-warm p-3">
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-navy [overflow-wrap:anywhere]">{formatAnswer(item, v.value, state.rooms)}</p>
      {v.note && <p className="text-sm [overflow-wrap:anywhere]">Бележка: {v.note}</p>}
      <Button variant="secondary" disabled={busy} className="mt-auto !px-2" onClick={() => void keep(which)}>Запази този</Button>
    </div>
  )
  return (
    <section className="space-y-2 rounded-card border border-line p-3">
      <h3 className="text-base">{where}: {item?.label ?? c.questionKey}</h3>
      <div className="grid gap-2 min-[360px]:grid-cols-2">
        {side('mine', 'Това устройство', c.mine)}
        {side('theirs', `Другото, ${formatDateTime(new Date(c.theirs.answeredAt))}`, c.theirs)}
      </div>
    </section>
  )
}
