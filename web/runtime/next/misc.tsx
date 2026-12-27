import { lazy, Suspense, type ComponentType, type ImgHTMLAttributes, type ReactNode } from 'react'

/** next/dynamic */
export default function dynamic<P extends object>(load: () => Promise<ComponentType<P> | { default: ComponentType<P> }>, o: { loading?: () => ReactNode; ssr?: boolean } = {}) {
  const L = lazy(async () => { const m = await load(); return 'default' in m ? m : { default: m } })
  const Loading = o.loading
  return function Dynamic(p: P) { return <Suspense fallback={Loading ? <Loading /> : null}><L {...p} /></Suspense> }
}
/** next/image */
export function Image({ priority, fill, quality: _q, src, alt, ...p }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean; fill?: boolean; quality?: number; src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img alt={alt ?? ''} src={src} loading={priority ? 'eager' : 'lazy'} {...p} style={fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...p.style } : p.style} />
}
/** next/headers, next/cache, server-only: nothing to do in the browser */
export const revalidatePath = () => {}
