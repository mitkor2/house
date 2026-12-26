import type { ReactNode } from 'react'
import { Logo, Ruler } from './ui'

/** A whole page with one message: not found, error, link that no longer works. */
export function MessagePage({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-page">
      <div className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-12">
        <Logo className="h-14" />
        <h1 className="text-3xl">{title}</h1>
        {children}
        {actions && <div className="flex flex-col gap-3 pt-2 sm:flex-row">{actions}</div>}
      </div>
      <Ruler className="rotate-180" />
    </main>
  )
}
