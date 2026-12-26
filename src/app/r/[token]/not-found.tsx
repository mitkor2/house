import type { Metadata } from 'next'
import { ButtonLink, Logo } from '@/components/ui'

export const metadata: Metadata = { title: 'Връзката не е активна', robots: { index: false, follow: false } }
/** One answer for a wrong, expired and withdrawn link. */
export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-12">
      <Logo className="h-14" />
      <h1 className="text-2xl">Тази връзка не е активна</h1>
      <p>Възможно е да е изтекла, да е спряна или да е копирана непълно. Отворете я отново от последния имейл, който сте получили от нас.</p>
      <p>Ако докладът е споделен с Вас от друг човек, поискайте от него нова връзка.</p>
      <ButtonLink href="/" variant="secondary">Към House Check</ButtonLink>
    </main>
  )
}
