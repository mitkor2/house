'use client'
import { useEffect } from 'react'

/** On the sign-in screen: saved pages of the previous person are deleted. Unsent inspection data stays in that person's own database. */
export function ForgetPages() {
  useEffect(() => {
    if ('caches' in window) void caches.delete('hc-pages').catch(() => false)
  }, [])
  return null
}
