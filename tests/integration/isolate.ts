import { beforeAll } from 'vitest'
import { db } from '@/server/db'

/** Files share one database: each starts from empty tables. */
beforeAll(async () => {
  const tables = await db.$queryRaw<{ t: string }[]>`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((x) => x.t).join(', ')} RESTART IDENTITY CASCADE`)
})
