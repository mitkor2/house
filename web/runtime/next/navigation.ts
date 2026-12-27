import { startTransition, useMemo } from 'react'
import { payload } from '../data'
import { load, useLocation } from '../nav'

export class NotFoundSignal extends Error {}
export function notFound(): never { throw new NotFoundSignal('not found') }
/** In a page PHP has already redirected, so this only runs for client code. */
export function redirect(to: string): never { void load(to, 'push'); throw new Error('redirecting') }
const router = {
  push: (u: string) => startTransition(() => load(u, 'push')),
  replace: (u: string) => startTransition(() => load(u, 'replace')),
  refresh: () => startTransition(() => load(location.href, 'refresh')),
  back: () => history.back(), forward: () => history.forward(), prefetch: () => {},
}
export const useRouter = () => router
export const usePathname = () => useLocation().pathname
export function useSearchParams() { const { search } = useLocation(); return useMemo(() => new URLSearchParams(search), [search]) }
export function useParams() { useLocation(); return payload().params }
/** Never here: actions are addressed by name, not by a build hash. */
/** Thrown when the page is older than the server and its action is gone. */
export class OldPageError extends Error {}
export const unstable_isUnrecognizedActionError = (e: unknown) => e instanceof OldPageError
