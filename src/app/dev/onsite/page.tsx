import { notFound } from 'next/navigation'

/** Dev-only harness of the on-site screens over an in-memory store. ?ready=1&conflict=1&save=waiting|error&status=returned */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === 'production') notFound()
  const q = await searchParams
  const { Harness } = await import('./harness')
  return <Harness options={{ ready: !!q.ready, conflict: !!q.conflict, failing: !!q.failing, save: q.save as 'waiting' | undefined, status: q.status as 'returned' | undefined }} />
}
