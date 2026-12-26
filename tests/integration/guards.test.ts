import { afterAll, describe, expect, it } from 'vitest'
import { db, violates } from '@/server/db'
import { createRequest, createUser } from '../helpers/factory'

afterAll(() => db.$disconnect())
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h))

describe('database guards', () => {
  it('refuses overlapping visits of one engineer, even when booked in parallel', async () => {
    const e = await createUser('engineer')
    const book = async (from: number) => {
      const r = await createRequest()
      return db.appointment.create({ data: { requestId: r.id, engineerId: e.id, createdById: e.id, startsAt: at(from), endsAt: at(from + 2), blockedUntil: at(from + 3) } })
    }
    const results = await Promise.allSettled([book(8), book(8), book(10), book(9)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(violates(lost.reason, 'appointments_no_overlap')).toBe(true)
    await book(14)
  })
  it('keeps the audit log append-only', async () => {
    const row = await db.auditLog.create({ data: { action: 't', entity: 't' } })
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow()
    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: 'x' } })).rejects.toThrow()
  })
})
