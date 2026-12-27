import { randomUUID } from 'node:crypto'
import pg from 'pg'

/** Plain SQL: the server modules cannot be loaded by the Playwright runner. Invented data only. */
export async function withDb<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  // The hosting copy: load .data/php-<port>/env.sh before the run.
  if (process.env.HC_TEST_URL) return withMariaDb(process.env.HC_TEST_URL, fn)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await c.connect()
  try { return await fn(c) } finally { await c.end() }
}
/** Takes the same PostgreSQL statements and says them in the words of MariaDB. */
async function withMariaDb<T>(uri: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const { createConnection } = await import('mysql2/promise')
  const c = await createConnection({ uri, timezone: 'Z' })
  await c.query("SET time_zone = '+00:00'")
  const query = async (text: string, values: unknown[] = []) => {
    const order: unknown[] = []
    const sql = text.replace(/::(?:"\w+"|\w+)/g, '').replace(/([\w.]+)->>'(\w+)'/g, "JSON_VALUE($1, '\$.$2')").replace(/= ANY\((\$\d+)\)/g, 'IN ($1)').replace(/\bnow\(\)/g, 'now(3)')
      .replace(/\$(\d+)/g, (_, n: string) => { order.push(values[Number(n) - 1]); return '?' })
    const [r] = await c.query(sql, order)
    return Array.isArray(r) ? { rows: r, rowCount: r.length } : { rows: [], rowCount: r.affectedRows }
  }
  try { return await fn({ query } as unknown as pg.Client) } finally { await c.end() }
}
/** An opened visit of the demo engineer; `started` = already in progress. */
export function seedVisit(started: boolean, engineerEmail = 'engineer@demo.invalid') {
  return withDb(async (c) => {
    const [client, property, request, inspection] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const digits = String(Math.floor(Math.random() * 1e7)).padStart(7, '0')
    const engineer = (await c.query('SELECT id FROM users WHERE email = $1', [engineerEmail])).rows[0].id as string
    await c.query('INSERT INTO clients (id, name, phone) VALUES ($1, $2, $3)', [client, 'Тест Клиент', `+35988${digits}`])
    await c.query(`INSERT INTO properties (id, type, city, district) VALUES ($1, 'apartment', 'София', 'Тестов квартал')`, [property])
    await c.query(
      `INSERT INTO requests (id, number, status, client_id, property_id, consent_at, consent_version, track_token_hash, updated_at) VALUES ($1, $2, $3::"RequestStatus", $4, $5, now(), 'test', $6, now())`,
      [request, `E2E-${request.slice(0, 8)}`, started ? 'in_progress' : 'scheduled', client, property, request],
    )
    // Far apart, so repeated runs never overlap.
    const start = new Date(Date.UTC(2040, 0, 1) + Math.floor(Math.random() * 200_000) * 4 * 3600_000)
    const at = (h: number) => new Date(+start + h * 3600_000)
    await c.query('INSERT INTO appointments (id, request_id, engineer_id, starts_at, ends_at, blocked_until, created_by_id) VALUES ($1, $2, $3, $4, $5, $6, $3)', [randomUUID(), request, engineer, at(0), at(1), at(2)])
    await c.query(
      `INSERT INTO inspections (id, request_id, engineer_id, checklist_version_id, package_level, context, started_at, updated_at)
       SELECT $1, $2, $3, id, 'detailed', $4, $5, now() FROM checklist_versions WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`,
      [inspection, request, engineer, JSON.stringify({ propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 2, above20m: false, hasGas: false, hasPlan: false }), started ? new Date() : null],
    )
    return { requestId: request, inspectionId: inspection }
  })
}
