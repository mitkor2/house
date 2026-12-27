import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/server/db'
import { call } from './bridge'

type Job = { name: string; singleton_key: string; attempts: number; failed_at: Date | null; locked_until: Date | null }
const jobs = () => db.$queryRawUnsafe<Job[]>('SELECT name, singleton_key, attempts, failed_at, locked_until FROM jobs ORDER BY id')
const due = async (at: string) => { await call('server/jobs.scheduleDue', new Date(at)); return (await jobs()).map((j) => j.singleton_key) }
beforeEach(async () => { await db.$executeRawUnsafe('DELETE FROM jobs'); await db.$executeRawUnsafe('DELETE FROM rate_limits') })
afterAll(() => db.$disconnect())

describe('timetable', () => {
  it('queues reminders every hour from minute 5 and the nightly job from 3:20 in Sofia, once each', async () => {
    expect(await due('2027-01-10T01:04:00Z')).toEqual([])
    expect(await due('2027-01-10T01:05:00Z')).toEqual(['appointments.remind:2027-01-10T03 +02:00'])
    expect(await due('2027-01-10T01:20:00Z')).toEqual(['appointments.remind:2027-01-10T03 +02:00', 'maintenance.nightly:2027-01-10'])
    await db.$executeRawUnsafe('DELETE FROM jobs') // done, and still not again in the same hour
    expect(await due('2027-01-10T01:55:00Z')).toEqual([])
    expect(await due('2027-01-10T02:06:00Z')).toEqual(['appointments.remind:2027-01-10T04 +02:00'])
  })
  it('keeps both hours when the clock goes back', async () => {
    await due('2027-10-31T00:10:00Z')
    expect((await due('2027-10-31T01:10:00Z')).filter((k) => k.startsWith('appointments'))).toHaveLength(2)
  })
})
describe('cron', () => {
  const run = () => promisify(execFile)('php', ['php/bin/cron.php'], { env: process.env })
  const add = (attempts: number) => db.$executeRawUnsafe(`INSERT INTO jobs (name, data, singleton_key, run_at, attempts) VALUES ('no.such', '{}', 'k', '2020-01-01', ${attempts})`)
  it('retries later what failed and gives up in the end', async () => {
    await add(0)
    await run()
    expect((await jobs()).find((j) => j.singleton_key === 'k')).toMatchObject({ attempts: 1, failed_at: null, locked_until: null })
    await db.$executeRawUnsafe("UPDATE jobs SET attempts = 5, run_at = '2020-01-01'")
    await run()
    expect((await jobs()).find((j) => j.singleton_key === 'k')).toMatchObject({ attempts: 6, failed_at: expect.any(Date) })
  })
  it('stops a job that never lived to report', async () => {
    await add(6)
    await run()
    expect((await jobs()).find((j) => j.singleton_key === 'k')).toMatchObject({ attempts: 6, failed_at: expect.any(Date) })
  })
  it('does nothing while another one works', async () => {
    await add(0)
    const other = spawn('php', ['-r', 'require "php/src/bootstrap.php"; HC\\db()->raw("SELECT GET_LOCK(?, 0)", ["hc-cron:" . substr(sha1(HC\\cfg()["db_dsn"]), 0, 16)]); echo "held"; fgets(STDIN);'], { stdio: ['pipe', 'pipe', 'inherit'] })
    await once(other.stdout, 'data')
    await run()
    expect(await jobs()).toMatchObject([{ attempts: 0 }])
    other.stdin.end('\n')
    await once(other, 'exit')
    await run()
    expect((await jobs()).find((j) => j.singleton_key === 'k')).toMatchObject({ attempts: 1 })
  })
})
