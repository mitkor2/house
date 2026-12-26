'use client'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { cx } from '@/components/ui'

const KEY = 'hc.newRequestSound'
const POLL_MS = 20_000
/** Time-based lists („днес“, „просрочени“) move on without any new request. */
const REFRESH_EVERY = 3

const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  window.addEventListener('storage', l)
  return () => { listeners.delete(l); window.removeEventListener('storage', l) }
}
// Storage can be blocked by the browser; the choice then lasts until reload.
let fallback = false
function readSound() {
  try { return localStorage.getItem(KEY) === '1' } catch { return fallback }
}
function writeSound(on: boolean) {
  fallback = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* see above */ }
  listeners.forEach((l) => l())
}

let ctx: AudioContext | undefined
/** Two short notes, generated here so there is no file to load. */
async function chime() {
  ctx ??= new AudioContext()
  await ctx.resume()
  ;[880, 1174.7].forEach((frequency, i) => {
    const at = ctx!.currentTime + i * 0.18
    const osc = new OscillatorNode(ctx!, { type: 'sine', frequency })
    const gain = new GainNode(ctx!, { gain: 0 })
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.25, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.5)
    osc.connect(gain).connect(ctx!.destination)
    osc.start(at)
    osc.stop(at + 0.55)
  })
}

/** Announces requests submitted while the screen is open and refreshes it. */
export function NewRequestWatcher({ knownIds }: { knownIds: string[] }) {
  const router = useRouter()
  const sound = useSyncExternalStore(subscribe, readSound, () => false)
  const known = useRef<Set<string>>(null)
  const [fresh, setFresh] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const polls = useRef(0)

  const poll = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/requests/recent', { cache: 'no-store' })
      if (res.status === 401) return setProblem('Сесията изтече. Влезте отново.')
      if (!res.ok) throw new Error()
      const { ids } = (await res.json()) as { ids: string[] }
      setProblem(null)
      const seen = (known.current ??= new Set(knownIds))
      const added = ids.filter((id) => !seen.has(id))
      added.forEach((id) => seen.add(id))
      polls.current += 1
      if (added.length) {
        setFresh((n) => n + added.length)
        if (readSound()) chime().catch(() => {})
      }
      if (added.length || polls.current % REFRESH_EVERY === 0) router.refresh()
    } catch {
      setProblem('Няма връзка. Новите заявки ще се появят, щом се върне.')
    }
  }, [knownIds, router])

  useEffect(() => {
    const t = setInterval(poll, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void poll() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [poll])
  // Browsers keep audio locked after a reload until the first touch.
  useEffect(() => {
    if (!sound) return
    const unlock = () => { ctx ??= new AudioContext(); void ctx.resume() }
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [sound])

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <label className="flex min-h-12 cursor-pointer items-center gap-2.5 font-semibold text-navy">
        <input
          type="checkbox" checked={sound} className="size-5 accent-navy"
          onChange={(e) => { writeSound(e.target.checked); if (e.target.checked) chime().catch(() => {}) }}
        />
        Звук при нова заявка
      </label>
      <p role="status" className={cx('font-semibold', problem ? 'text-sev-red' : 'text-sand-dark')}>
        {problem ?? (fresh ? `Нови заявки, откакто гледате: ${fresh}` : '')}
      </p>
    </div>
  )
}
