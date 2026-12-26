'use client'
import { useState } from 'react'
import { InspectionView } from '@/components/inspection/view'
import { makeFakeHook, type FakeOptions } from './use-fake-inspection'

export default function FakeScreen({ options }: { options: FakeOptions }) {
  const [useFake] = useState(() => makeFakeHook(options))
  return <InspectionView {...useFake('fake')} />
}
