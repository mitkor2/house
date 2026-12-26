'use client'
import { useState } from 'react'
import { Button, cx, Notice } from '@/components/ui'
import { isApproved, type VisibleScope } from '@/domain/checklist/visibility'
import { nextRoomName, roomKindName, roomKinds } from '@/domain/checklist/rooms'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { PlanCard } from './plan'
import { scopeHash } from './route'
import { Sheet } from './sheet'

export type Progress = Record<string, { done: number; total: number }>

export function RoomLinks({ scopes, progress, current }: { scopes: VisibleScope[]; progress: Progress; current?: string }) {
  const { go } = useCtx()
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-white shadow-card">
      {scopes.map((s) => {
        const p = progress[s.scope] ?? { done: 0, total: 0 }
        const full = p.done >= p.total
        return (
          <li key={s.scope}>
            <button type="button" onClick={() => go(scopeHash(s.scope))} aria-current={current === s.scope ? 'page' : undefined} className={cx('flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left hover:bg-warm', current === s.scope && 'bg-warm-2')}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug text-navy [overflow-wrap:anywhere]">{s.title}</span>
                <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-warm-2"><span className={cx('block h-full', full ? 'bg-sev-green' : 'bg-sand')} style={{ width: `${p.total ? (100 * p.done) / p.total : 100}%` }} /></span>
              </span>
              <span className={cx('flex shrink-0 items-center gap-1 text-sm tabular-nums', full && 'font-semibold text-sev-green')}>{full && <Icon name="check" className="size-4" />}{p.done} от {p.total}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function AddRoom() {
  const { state, actions, run, readOnly, go } = useCtx()
  const [open, setOpen] = useState(false)
  if (readOnly) return null
  const add = async (kind: string) => {
    setOpen(false)
    const room = await run(actions.addRoom(kind, nextRoomName(state.checklist, kind, state.rooms)))
    if (room) go(scopeHash(room.id))
  }
  return (
    <>
      <Button variant="secondary" className="w-full" onClick={() => setOpen(true)}><Icon name="plus" />Добави помещение</Button>
      {open && (
        <Sheet title="Ново помещение" onClose={() => setOpen(false)}>
          <div className="grid grid-cols-2 gap-2">
            {roomKinds(state.checklist).filter((k) => isApproved(state.checklist.rooms[k]!)).map((k) => <Button key={k} variant="secondary" className="!px-2" onClick={() => void add(k)}>{roomKindName(state.checklist, k)}</Button>)}
          </div>
        </Sheet>
      )}
    </>
  )
}

export function RoomListScreen({ scopes, progress }: { scopes: VisibleScope[]; progress: Progress }) {
  const { state, go, readOnly } = useCtx()
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-28">
      <div>
        <p className="text-sm">{state.requestNumber}</p>
        <h1 className="text-2xl">{state.address}</h1>
      </div>
      {state.status === 'returned' && state.returnNote && <Notice tone="warn"><strong className="block">Върнат за поправка</strong><span className="whitespace-pre-wrap">{state.returnNote}</span></Notice>}
      {readOnly && <Notice>Огледът е предаден. Отговорите са само за четене.</Notice>}
      <RoomLinks scopes={scopes} progress={progress} />
      <AddRoom />
      <PlanCard />
      <Button variant="quiet" className="w-full" onClick={() => go('property')}>Данни за имота</Button>
      <BottomBar><Button className="mx-auto w-full max-w-xl" onClick={() => go('review')}>Преглед преди предаване</Button></BottomBar>
    </div>
  )
}

export function BottomBar({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">{children}</div>
}
