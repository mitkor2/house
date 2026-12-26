'use client'
import { MessagePage } from '@/components/message-page'
import { Button, ButtonLink } from '@/components/ui'

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <MessagePage title="Нещо се обърка" actions={<><Button onClick={retry}>Опитай отново</Button><ButtonLink href="/" variant="secondary">Към началната страница</ButtonLink></>}>
      <title>Грешка | House Check</title>
      <p role="alert">Страницата не се зареди. Опитайте отново след малко.</p>
      {error.digest && <p className="text-sm">Код на грешката: {error.digest}</p>}
    </MessagePage>
  )
}
