import type { AnchorHTMLAttributes, MouseEvent, Ref } from 'react'
import { load } from '../nav'

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean; replace?: boolean; scroll?: boolean; ref?: Ref<HTMLAnchorElement> }
export default function Link({ prefetch: _p, replace, scroll: _s, onClick, ...p }: Props) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (p.target && p.target !== '_self') || p.download !== undefined) return
    const to = new URL(p.href, location.href)
    if (to.origin !== location.origin || (to.pathname === location.pathname && to.search === location.search && to.hash)) return
    e.preventDefault()
    load(to.href, replace ? 'replace' : 'push').catch(() => location.assign(to))
  }
  return <a {...p} onClick={go} />
}
