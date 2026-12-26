'use client'
import { useInspection } from '@/client/inspection/store'
import { InspectionView } from '@/components/inspection/view'

export default function Live({ id }: { id: string }) {
  return <InspectionView {...useInspection(id)} />
}
