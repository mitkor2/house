'use client'
import { Component, useEffect, type ReactNode } from 'react'
import { useInspection } from '@/client/inspection/store'

/** What this device still holds. `clear` is the only state in which the inspection may be submitted. */
export type SyncStatus = { clear: boolean; message: string | null; loading?: boolean }

function Watch({ id, onChange }: { id: string; onChange: (s: SyncStatus) => void }) {
  const { state, error } = useInspection(id)
  const save = state?.save
  const conflicts = state?.conflicts.length ?? 0
  // An inspection that was never opened on this device has nothing here to lose.
  const status: SyncStatus | null = !state ? (error ? { clear: true, message: null } : null)
    : conflicts ? { clear: false, message: `Има различни отговори от две устройства (${conflicts}). Изберете верните във въпросника.` }
    : save?.kind === 'waiting' ? { clear: false, message: `Чака връзка (${save.count}). Предаването е възможно, след като всичко се изпрати.` }
    : save?.kind === 'error' ? { clear: false, message: `Грешка при изпращане (${save.count}): ${save.message}` }
    : { clear: true, message: null }
  const clear = status?.clear
  const message = status?.message ?? null
  // Until the store has loaded, the screen keeps its own „checking“ state.
  useEffect(() => { if (clear !== undefined) onChange({ clear, message }) }, [clear, message, onChange])
  return null
}
class Boundary extends Component<{ children: ReactNode; onChange: (s: SyncStatus) => void }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch(e: unknown) {
    // The placeholder store keeps nothing on the device; any other failure means we cannot know, so submission stays closed.
    const placeholder = e instanceof Error && e.message === 'not implemented'
    this.props.onChange(placeholder ? { clear: true, message: null } : { clear: false, message: 'Не можем да прочетем записаното на устройството. Отворете въпросника и опитайте отново.' })
  }
  override render() { return this.state.failed ? null : this.props.children }
}
export const SyncGate = (p: { id: string; onChange: (s: SyncStatus) => void }) => <Boundary onChange={p.onChange}><Watch {...p} /></Boundary>
