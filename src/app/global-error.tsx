'use client'
import ErrorPage from './error'
import { manrope } from './font'
import './globals.css'

/** Replaces the root layout, so it brings the language, the font and the styles itself. */
export default function GlobalError(props: React.ComponentProps<typeof ErrorPage>) {
  return <html lang="bg" className={manrope.variable}><body><ErrorPage {...props} /></body></html>
}
