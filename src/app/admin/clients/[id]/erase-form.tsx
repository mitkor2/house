'use client'
import { useActionState, useState } from 'react'
import { Button, Field, inputClass, Notice } from '@/components/ui'
import { erase } from './actions'
import { ERASE_WORD } from './word'

export function EraseForm({ clientId }: { clientId: string }) {
  const [state, submit, pending] = useActionState(erase.bind(null, clientId), null)
  const [word, setWord] = useState('')
  return (
    <form action={submit} className="space-y-4">
      {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
      <Field id="confirm" label={`Напишете ${ERASE_WORD}, за да потвърдите`}>
        <input id="confirm" name="confirm" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} className={inputClass} />
      </Field>
      <Button type="submit" variant="danger" disabled={pending || word.trim() !== ERASE_WORD}>{pending ? 'Изтриваме…' : 'Изтрий данните'}</Button>
    </form>
  )
}
