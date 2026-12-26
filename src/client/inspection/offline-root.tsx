'use client'
import { usePathname } from 'next/navigation'
import { createContext, useEffect, useState } from 'react'
import { Engine } from './engine'

export const EngineContext = createContext<Engine | null>(null)

/** Starts the local store of the signed-in person and the service worker for everything under /engineer. */
export function OfflineRoot({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [engine, setEngine] = useState<Engine | null>(null)
  const path = usePathname()

  useEffect(() => {
    const e = new Engine(userId)
    const stop = e.start()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the engine owns timers and a database, so it lives exactly as long as this effect
    setEngine(e)
    return stop
  }, [userId])

  useEffect(() => {
    if (!engine || !('serviceWorker' in navigator)) return
    let live = true
    void (async () => {
      const dev = process.env.NODE_ENV === 'development' ? '?dev' : ''
      // Whole-site scope: after signing in the document still counts as /login and a narrower worker would not serve it.
      await navigator.serviceWorker.register(`/sw.js${dev}`, { scope: '/', updateViaCache: 'none' })
      const { active } = await navigator.serviceWorker.ready
      const known = await engine.knownInspections().catch(() => [])
      // The first visit and moves inside the app never pass through the worker as page loads, so it is told what to keep.
      const done = new MessageChannel()
      done.port1.onmessage = (e: MessageEvent<{ kept: string[] }>) => { if (live && e.data.kept.includes(path)) document.documentElement.dataset.offline = path }
      active?.postMessage({ type: 'keep', userId, page: path, others: ['/engineer', ...known.map((id) => `/engineer/inspections/${id}`)] }, [done.port2])
    })().catch(() => { /* no worker (private mode): the page still works while open */ })
    return () => { live = false }
  }, [engine, path, userId])

  return <EngineContext.Provider value={engine}>{children}</EngineContext.Provider>
}
