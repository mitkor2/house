import { redirect } from 'next/navigation'
import { Notice } from '@/components/ui'
import { requirePage } from '@/server/auth/session'

/** Sends each person to the workspace of their first role. */
export default async function Page() {
  const u = await requirePage()
  if (u.roles.includes('admin')) redirect('/admin')
  if (u.roles.includes('engineer')) redirect('/engineer')
  if (u.roles.includes('reviewer')) redirect('/review')
  return <main className="p-6"><Notice tone="warn">Профилът Ви няма роля. Обърнете се към админ.</Notice></main>
}
