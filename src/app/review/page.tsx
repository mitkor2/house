import { redirect } from 'next/navigation'
import { requirePage } from '@/server/auth/session'

/** The list lives in „Доклади“; older e-mails still point here. */
export default async function Page() {
  await requirePage('admin')
  redirect('/admin/reports')
}
