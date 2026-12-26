import type { Metadata } from 'next'
import { MessagePage } from '@/components/message-page'
import { ButtonLink } from '@/components/ui'

export const metadata: Metadata = { title: 'Линкът не е активен', robots: { index: false, follow: false } }
/** One answer for a wrong, expired and withdrawn link. */
export default function NotFound() {
  return (
    <MessagePage title="Този линк не е активен" actions={<ButtonLink href="/" variant="secondary">Към началната страница</ButtonLink>}>
      <p>Възможно е да е изтекъл, да е спрян или да е копиран непълно. Отворете го отново от последния имейл, който сте получили от нас.</p>
      <p>Ако докладът е споделен с Вас от друг човек, поискайте от него нов линк.</p>
    </MessagePage>
  )
}
