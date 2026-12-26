import 'dotenv/config'
import { db } from '../src/server/db'
import { seedBase } from '../src/server/seed/base'
import { seedDemoUsers } from '../src/server/seed/demo'

await seedBase(db)
// Demo accounts have a public password and must never reach production.
if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO !== 'false') await seedDemoUsers(db)
await db.$disconnect()
