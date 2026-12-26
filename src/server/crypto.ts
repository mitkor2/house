import 'server-only'
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { env } from './env'

const key = (purpose: string) => Buffer.from(hkdfSync('sha256', env().APP_SECRET, 'housecheck', purpose, 32))

/** 256-bit URL-safe token. Store only hashToken(token). */
export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
export const hmac = (purpose: string, data: string) => createHmac('sha256', key(purpose)).update(data).digest('base64url')
export function hmacValid(purpose: string, data: string, signature: string): boolean {
  const a = Buffer.from(hmac(purpose, data))
  const b = Buffer.from(signature)
  return a.length === b.length && timingSafeEqual(a, b)
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key('encrypt'), iv)
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')
}
export function decrypt(blob: string): string {
  const b = Buffer.from(blob, 'base64')
  const d = createDecipheriv('aes-256-gcm', key('encrypt'), b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}
/** Request tracking link: derived, so e-mails can be built later without storing the token. */
export const trackToken = (requestId: string) => hmac('track', requestId)
