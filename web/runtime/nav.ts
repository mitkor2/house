import { useSyncExternalStore } from 'react'

type Mode = 'push' | 'replace' | 'refresh' | 'pop'
let loader: (url: string, mode: Mode) => Promise<void> = async () => {}
export const setLoader = (f: typeof loader) => { loader = f }
export const load = (url: string, mode: Mode) => loader(url, mode)

let version = 0
const listeners = new Set<() => void>()
export const bump = () => { version += 1; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l) }
/** Re-renders after every page change. */
export function useLocation() { useSyncExternalStore(subscribe, () => version); return location }
