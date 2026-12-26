import { MessagePage } from '@/components/message-page'
import { ButtonLink } from '@/components/ui'

export default function NotFound() {
  return (
    <MessagePage title="Линкът не е намерен" actions={<ButtonLink href="/" variant="secondary">Към началната страница</ButtonLink>}>
      <p>Проверете дали сте копирали целия линк. Ако проблемът остане, обадете ни се.</p>
    </MessagePage>
  )
}
