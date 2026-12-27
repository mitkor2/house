import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '@/generated/prisma-mysql/client'

const g = globalThis as { hcMaria?: PrismaClient }
const u = new URL(process.env.HC_TEST_URL!)
/** Same models as in production, on the MariaDB that PHP writes to. */
const client = (g.hcMaria ??= new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port), user: u.username, password: u.password, database: u.pathname.slice(1), connectionLimit: 6, timezone: 'Z', allowPublicKeyRetrieval: true }) }))
/** PHP works on its own connection: an open transaction here would only make it wait, so the callback runs without one. */
export const db = new Proxy(client, { get: (t, k) => (k === '$transaction' ? (x: unknown) => (typeof x === 'function' ? (x as (c: unknown) => unknown)(t) : Promise.all(x as Promise<unknown>[])) : Reflect.get(t, k)) }) as typeof client
export type Tx = typeof client
export const violates = (e: unknown, c: string) => String(e instanceof Error ? `${e.message} ${JSON.stringify(e)}` : e).includes(c)
