'use client'
import { useActionState } from 'react'
import { Button, Notice } from '@/components/ui'
import { openVisit } from './actions'

export function OpenButton({ requestId }: { requestId: string }) {
  const [state, submit, pending] = useActionState(openVisit, null)
  return (
    <form action={submit} className="space-y-2">
      <input type="hidden" name="requestId" value={requestId} />
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" disabled={pending} className="w-full">Отвори огледа</Button>
    </form>
  )
}
