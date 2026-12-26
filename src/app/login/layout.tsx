import { ForgetPages } from '@/client/inspection/forget-pages'
import { Logo, Ruler } from '@/components/ui'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-warm">
      <ForgetPages />
      <div className="mx-auto w-full max-w-md flex-1 px-4 py-12">
        <Logo className="mb-10 h-14" />
        {children}
      </div>
      <Ruler className="rotate-180" />
    </main>
  )
}
