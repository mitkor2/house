import type { Metadata } from 'next'
import { ForgetPages } from '@/client/inspection/forget-pages'
import { APP_METADATA } from '@/components/app-metadata'
import { Logo, Ruler } from '@/components/ui'

export const metadata: Metadata = APP_METADATA

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-page">
      <ForgetPages />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-10 sm:justify-center">
        <Logo className="mb-8 h-14 self-start" />
        <div className="rounded-card border border-line bg-white p-5 shadow-lift sm:p-8">{children}</div>
      </div>
      <Ruler className="rotate-180" />
    </main>
  )
}
