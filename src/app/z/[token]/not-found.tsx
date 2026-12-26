import Link from 'next/link'
import { Logo } from '@/components/ui'

export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <Link href="/"><Logo className="mb-10 h-12" /></Link>
      <h1 className="text-3xl">Линкът не е намерен</h1>
      <p className="mt-3">Проверете дали сте копирали целия линк. Ако проблемът остане, обадете ни се.</p>
    </main>
  )
}
