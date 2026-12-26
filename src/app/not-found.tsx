import type { Metadata } from 'next'
import { MessagePage } from '@/components/message-page'
import { ButtonLink } from '@/components/ui'

export const metadata: Metadata = { title: 'Страницата не е намерена', robots: { index: false } }

export default function NotFound() {
  return (
    <MessagePage title="Страницата не е намерена" actions={<><ButtonLink href="/">Към началната страница</ButtonLink><ButtonLink href="/zayavi" variant="secondary">Заяви оглед</ButtonLink></>}>
      <p>Адресът е сгрешен или страницата вече я няма.</p>
    </MessagePage>
  )
}
