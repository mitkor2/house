'use client'
import { useSyncExternalStore } from 'react'

/** Screens live in the URL hash: no request to the server, and the Back button works offline. */
export type Route = { screen: 'list' } | { screen: 'property' } | { screen: 'review' } | { screen: 'scope'; scope: string; question: string | null }

const subscribe = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
export const useHash = () => useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => '')
export function setHash(hash: string) { window.location.hash = hash }

export const scopeHash = (scope: string, question?: string) => `s/${scope}${question ? `/${question}` : ''}`
export function parseRoute(hash: string): Route {
  const [head, scope, question] = hash.split('/')
  if (head === 's' && scope) return { screen: 'scope', scope, question: question || null }
  if (head === 'property' || head === 'review') return { screen: head }
  return { screen: 'list' }
}
