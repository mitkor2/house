import { redirect } from 'next/navigation'
import { requirePage } from '@/server/auth/session'

/** The work starts from the requests. */
export default async function Page() {
  await requirePage('admin')
  redirect('/admin/requests')
}
