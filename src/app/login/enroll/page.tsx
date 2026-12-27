import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import QRCode from 'qrcode'
import { pendingSession } from '@/server/auth/session'
import { enrolment } from '@/server/pages/login'
import { CodeForm } from '../form'

export const metadata: Metadata = { title: 'Двуфакторна защита', robots: { index: false } }
export default async function Page() {
  const s = await pendingSession()
  if (!s) redirect('/login')
  if (s.user.totpEnabledAt) redirect('/login/verify')
  const { secret, uri } = await enrolment(s.userId)
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: '#0B2239' } })
  return (
    <div className="space-y-6">
      <h1 className="text-2xl">Включете двуфакторна защита</h1>
      <p>Админ профилът иска втора стъпка. Сканирайте кода с приложение за кодове и въведете показаното число.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
      <img src={qr} alt="QR код за приложението" width={220} height={220} />
      <p>Не може да сканирате? Въведете ръчно: <code className="block break-all bg-white p-2 text-navy" data-testid="totp-secret">{secret}</code></p>
      <CodeForm />
    </div>
  )
}
