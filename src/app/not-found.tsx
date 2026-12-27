import type { Metadata } from 'next'
import { connection } from 'next/server'
import { MessagePage } from '@/components/message-page'
import { ButtonLink } from '@/components/ui'

export const metadata: Metadata = { title: 'Страницата не е намерена', robots: { index: false } }

export default async function NotFound() {
  // A page made at build time has no nonce, so its own scripts would be blocked by the CSP.
  await connection()
  return (
    <MessagePage title="Страницата не е намерена" actions={<><ButtonLink href="/">Към началната страница</ButtonLink><ButtonLink href="/zayavi" variant="secondary">Заяви оглед</ButtonLink></>}>
      <p>Адресът е сгрешен или страницата вече я няма.</p>
    </MessagePage>
  )
}
