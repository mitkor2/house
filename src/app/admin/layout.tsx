import type { Metadata } from 'next'
import { APP_METADATA } from '@/components/app-metadata'

export const metadata: Metadata = APP_METADATA
export default function Layout({ children }: { children: React.ReactNode }) { return children }
