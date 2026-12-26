import 'dotenv/config'
import { execFileSync } from 'node:child_process'
import pg from 'pg'

/** Rebuilds a dedicated `<db>_test` database, so tests never touch development data. */
export default async function setup() {
  const url = new URL(process.env.DATABASE_URL!)
  if (!url.pathname.endsWith('_test')) url.pathname += '_test'
  const name = url.pathname.slice(1)
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString() })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  await admin.query(`CREATE DATABASE "${name}"`)
  await admin.end()
  process.env.DATABASE_URL = url.toString()
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' })
}
