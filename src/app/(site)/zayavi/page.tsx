import type { Metadata } from 'next'
import { publicPackages, siteSettings } from '@/server/site/data'
import { RequestForm } from './request-form'

export const metadata: Metadata = { title: 'Заяви оглед', description: 'Обадете се или оставете телефон и ще Ви звъннем, за да уговорим технически оглед на жилище.', alternates: { canonical: '/zayavi' } }

export default async function Page() {
  const [packages, { phone, hours }] = await Promise.all([publicPackages(), siteSettings()])
  return <RequestForm packages={packages} phone={phone} hours={hours} />
}
