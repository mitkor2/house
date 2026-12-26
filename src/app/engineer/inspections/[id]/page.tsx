import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requirePage } from '@/server/auth/session'
import { ownsInspection } from '@/server/inspections/visits'
import { InspectionScreen } from './screen'

export const metadata: Metadata = { title: 'Оглед' }

/** Thin on purpose: checks access and hands over to the device, so the cached page works offline. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage('engineer')
  const { id } = await params
  if (!z.uuid().safeParse(id).success || !(await ownsInspection(user.id, id))) notFound()
  return <InspectionScreen id={id} />
}
