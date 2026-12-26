'use client'
import dynamic from 'next/dynamic'
import type { FakeOptions } from '../../../../tests/fakes/use-fake-inspection'

// In a production build the branch is dead code, so the fake never reaches a bundle.
const Fake = process.env.NODE_ENV === 'production' ? () => null : dynamic(() => import('../../../../tests/fakes/fake-screen'), { ssr: false })
export function Harness({ options }: { options: FakeOptions }) {
  return <Fake options={options} />
}
