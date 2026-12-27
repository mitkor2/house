/** Found by the review of the hosting copy: odd input from outside must be refused, never end in a 500 or in the log. */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { call } from './bridge'

const raw = async (method: string, path: string, query: Record<string, string> = {}, headers: Record<string, string> = {}, body = '') =>
  (await call('http', method, path, query, headers, Buffer.from(body).toString('base64'))) as { status: number }
const action = (args: string) => {
  const origin = process.env.HC_APP_URL!
  return raw('POST', '/_action', {}, { origin, host: new URL(origin).host }, `{"id":"(site)/zayavi/actions.submit","args":[${args}]}`)
}

describe('input from outside', () => {
  it('refuses a date that is not one and does not write its text to the log', async () => {
    const name = `Име Фамилия ${Date.now()}`
    expect((await action(JSON.stringify({ $d: name }))).status).toBe(400)
    expect((await action('{"$d":["x"]}')).status).toBe(400)
    const log = process.env.HC_LOG_FILE!
    expect(existsSync(log) ? readFileSync(log, 'utf8') : '').not.toContain('Име Фамилия')
  })
  it('answers an address with a line break without failing', async () => {
    expect((await raw('GET', '/admin/x\r\nX-Evil:1')).status).toBe(404)
  })
  it('reads a picture with a cut off EXIF block as one without rotation', async () => {
    // What the file holds after its picture data: a header without the offset that must follow.
    expect(await call('server/inspections/pictures.orientation', 'eXIfMM\0*', 'png')).toBe(1)
    expect(await call('server/inspections/pictures.orientation', 'EXIF\0\0\0\0II*\0', 'webp')).toBe(1)
  })
})
