'use client'
import { useEffect, useRef } from 'react'

/** After a refused submit the cursor goes to the first field with an error. `result` is a new object for every attempt. */
export function useErrorFocus(result: unknown) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { if (result) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus() }, [result])
  return form
}
