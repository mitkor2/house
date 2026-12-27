import { db } from '@/server/db'

/** "table: text" for every table with a row that contains one of the texts in any column. Works on PostgreSQL and on the MariaDB of the PHP copy. */
export async function tablesHolding(texts: string[]): Promise<string[]> {
  const maria = !!process.env.HC_BRIDGE_PORT
  const columns = await db.$queryRawUnsafe<{ t: string; c: string }[]>(`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = ${maria ? 'DATABASE()' : "'public'"}`)
  const out: string[] = []
  for (const t of new Set(columns.map((x) => x.t))) {
    const row = maria ? `CONCAT_WS(' ', ${columns.filter((x) => x.t === t).map((x) => `CONVERT(\`${x.c}\` USING utf8mb4) COLLATE utf8mb4_bin`).join(', ')})` : 'x::text'
    for (const p of texts) if ((await db.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM ${maria ? `\`${t}\`` : `"${t}"`} x WHERE ${row} LIKE ${maria ? '?' : '$1'} LIMIT 1`, `%${p}%`)).length) out.push(`${t}: ${p}`)
  }
  return out
}
