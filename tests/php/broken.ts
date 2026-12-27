import { db } from '@/server/db'

/** Runs `fn` while a table is missing: the way to make one step of PHP fail without a hook in its code. */
export async function without<T>(table: 'message_log' | 'jobs', fn: () => Promise<T>): Promise<T> {
  await db.$executeRawUnsafe(`RENAME TABLE ${table} TO ${table}_away`)
  try { return await fn() } finally { await db.$executeRawUnsafe(`RENAME TABLE ${table}_away TO ${table}`) }
}
export const jobsFor = (messageIds: string[]) => db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM jobs WHERE name = 'message.send' AND singleton_key IN (${messageIds.map((i) => `'${i}'`).join(',')})`).then((r) => Number(r[0]!.n))
