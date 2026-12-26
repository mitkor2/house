import { currentUser } from '@/server/auth/session'
import { StaffShell } from './staff-shell'
import { ButtonLink } from './ui'

/** Someone else's record and a missing one look the same. */
export async function StaffNotFound() {
  const user = await currentUser()
  const body = (
    <div className="space-y-4">
      <h1 className="text-2xl sm:text-3xl">Няма такава страница</h1>
      <p>Записът е изтрит, адресът е сгрешен или нямате достъп до него.</p>
      <ButtonLink href="/home">Към началото</ButtonLink>
    </div>
  )
  return user ? <StaffShell user={user}>{body}</StaffShell> : <main className="mx-auto max-w-xl px-4 py-12">{body}</main>
}
