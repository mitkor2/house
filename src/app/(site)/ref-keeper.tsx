'use client'
import { useEffect } from 'react'

export const REF_KEY = 'hc_ref'
/** Remembers who referred the visitor until the tab is closed. No cookie. */
export function RefKeeper() {
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('ref')?.trim()
    try {
      if (code) sessionStorage.setItem(REF_KEY, code.slice(0, 60))
    } catch { /* storage is blocked: the request is still accepted, only without a partner */ }
  }, [])
  return null
}
