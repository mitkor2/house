'use client'
import dynamic from 'next/dynamic'

// Browser only: everything comes from the store on the device.
const Live = dynamic(() => import('./live'), { ssr: false, loading: () => <p role="status" className="p-6 text-center">Зарежда се…</p> })
export function InspectionScreen({ id }: { id: string }) {
  return <Live id={id} />
}
