import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '@/app/admin/requests/[id]/actions'
import { GET } from '@/app/api/admin/requests/recent/route'
import type { RoleName } from '@/generated/prisma/client'
import { hashToken, newToken } from '@/server/crypto'
import { db } from '@/server/db'
import { cancelRequest, recordCall, resumeCalling, returnToCalling } from '@/server/requests/calls'
import { applyPrice, setManualPrice, updateDetails, updateInternal } from '@/server/requests/update'
import { createRequest, createUser } from '../helpers/factory'

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (jar.token ? { value: jar.token } : undefined) }) }))
beforeEach(() => { jar.token = undefined })
afterAll(() => db.$disconnect())

async function signInAs(...roles: RoleName[]) {
  const u = await createUser(...roles)
  if (roles.includes('admin')) await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: new Date() } })
  jar.token = newToken()
  await db.session.create({ data: { tokenHash: hashToken(jar.token), userId: u.id, mfaPassed: true, expiresAt: new Date(Date.now() + 60_000) } })
}
const every: Record<keyof typeof actions, (id: string) => Promise<{ ok: boolean; code?: string }>> = {
  recordCallAction: (requestId) => actions.recordCallAction({ requestId, attemptId: randomUUID(), outcome: 'no_answer' }),
  cancelRequestAction: (requestId) => actions.cancelRequestAction({ requestId, reason: 'x' }),
  returnToCallingAction: (requestId) => actions.returnToCallingAction({ requestId, reason: 'x' }),
  resumeCallingAction: (requestId) => actions.resumeCallingAction(requestId),
  saveDetailsAction: (requestId) => actions.saveDetailsAction(requestId, { hasGas: true }),
  saveInternalAction: (requestId) => actions.saveInternalAction(requestId, { engineerFee: '1' }),
  applyPriceAction: (requestId) => actions.applyPriceAction(requestId, null),
  setManualPriceAction: (requestId) => actions.setManualPriceAction(requestId, '250', null),
  closeRequestAction: (id) => actions.closeRequestAction(id),
}

describe('admin only', () => {
  it('covers every exported action', () => expect(Object.keys(every).sort()).toEqual(Object.keys(actions).sort()))
  it.each([['anonymous', []], ['engineer', ['engineer']], ['reviewer', ['reviewer']], ['engineer and reviewer', ['engineer', 'reviewer']]] as [string, RoleName[]][])('refuses %s everywhere', async (_name, roles) => {
    const { id } = await createRequest()
    if (roles.length) await signInAs(...roles)
    const code = roles.length ? 'forbidden' : 'unauthenticated'
    for (const [name, run] of Object.entries(every)) expect(await run(id), name).toMatchObject({ ok: false, code })
    const res = await GET()
    expect(res.status).toBe(roles.length ? 403 : 401)
    expect(await res.json()).not.toHaveProperty('ids')
    expect(await db.request.findUniqueOrThrow({ where: { id }, include: { calls: true, property: true } })).toMatchObject({ status: 'new', engineerFeeCents: null, calls: [], property: { hasGas: null } })
  })
  it('the functions behind the actions check the role too', async () => {
    const { id: requestId } = await createRequest()
    const actor = { id: (await createUser('engineer')).id, roles: ['engineer' as const] }
    const reason = 'x'
    for (const run of [
      () => recordCall({ requestId, attemptId: randomUUID(), outcome: 'talked', actor }), () => cancelRequest({ requestId, reason, actor }), () => returnToCalling({ requestId, reason, actor }),
      () => resumeCalling({ requestId, actor }), () => updateDetails({ requestId, input: {}, actor }), () => updateInternal({ requestId, input: {}, actor }), () => applyPrice({ requestId, expectedGrossCents: null, actor }), () => setManualPrice({ requestId, price: '250', expectedGrossCents: null, actor }),
    ]) await expect(run()).rejects.toMatchObject({ status: 403 })
  })
  it('works for an admin and polls ids only', async () => {
    const { id } = await createRequest()
    await signInAs('admin')
    expect(await every.recordCallAction(id)).toMatchObject({ ok: true, data: { noAnswerCount: 1 } })
    expect(await actions.recordCallAction({ requestId: id, attemptId: randomUUID(), outcome: 'call_later', callback: { date: '2020-01-01', time: '10:00' } })).toMatchObject({ ok: false, code: 'callback_invalid' })
    const body = await (await GET()).json()
    expect(Object.keys(body)).toEqual(['ids'])
    expect(body.ids).toContain(id)
  })
})
