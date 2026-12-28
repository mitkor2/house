/** Putting the platform on the home screen or the desktop. Chrome and Edge open their own window; the others only have a menu, so the person is told where it is. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
export type InstallGuide = 'ios' | 'android' | 'mac' | 'firefox' | 'desktop'

export function installGuide(userAgent: string, touchPoints: number): InstallGuide {
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  if (/Firefox\//.test(userAgent)) return 'firefox'
  return /Macintosh/.test(userAgent) && !/Chrome\/|Edg\//.test(userAgent) ? 'mac' : 'desktop'
}

const HIDE_KEY = 'hc-install-hidden'
let offer: InstallEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())

if (typeof window !== 'undefined') {
  // The browser offers once, often before the button is drawn, so the offer is kept for the click.
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallEvent; tell() })
  window.addEventListener('appinstalled', () => { offer = null; installed = true; tell() })
}
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** True inside the installed application and right after installing. */
export const isInstalled = () => installed || window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const isHidden = () => { try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false } }
export const hide = () => { try { localStorage.setItem(HIDE_KEY, '1') } catch { /* private mode: it comes back next time */ } tell() }

/** False when this browser has no window of its own to show. */
export async function askBrowser(): Promise<boolean> {
  const e = offer
  if (!e) return false
  // An offer can be used only once; the browser sends another one if the person says no.
  offer = null
  await e.prompt()
  return true
}
