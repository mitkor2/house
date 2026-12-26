import type { Metadata } from 'next'
import { placeName } from '@/domain/site'
import { sofiaToday } from '@/domain/time'
import { getSetting } from '@/server/settings'
import { publicPackages, siteSettings } from '@/server/site/data'
import { RequestForm } from './request-form'

export const metadata: Metadata = { title: 'Заяви оглед', description: 'Заявете технически оглед на жилище. Ще Ви се обадим, за да уточним часа.', alternates: { canonical: '/zayavi' } }

export default async function Page() {
  const [packages, { phone, hours }, regions] = await Promise.all([publicPackages(), siteSettings(), getSetting('regions')])
  return (
    <RequestForm packages={packages} phone={phone} facts={{ today: sofiaToday(), workingDays: hours.days }} places={regions.filter((r) => !r.endsWith('област')).map(placeName)} />
  )
}
