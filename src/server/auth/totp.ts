import 'server-only'
import { Secret, TOTP } from 'otpauth'
import { decrypt, encrypt } from '../crypto'
import { db } from '../db'

const make = (secret: string, label = '') => new TOTP({ issuer: 'House Check', label, secret: Secret.fromBase32(secret), period: 30, digits: 6 })
export const newTotpSecret = () => new Secret({ size: 20 }).base32
export const totpUri = (secret: string, email: string) => make(secret, email).toString()
export const encryptTotp = encrypt

/** Accepts one step of clock drift. Each code works once, even for parallel requests. */
export async function consumeTotp(userId: string, code: string): Promise<boolean> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } })
  if (!user.totpSecretEnc) return false
  const delta = make(decrypt(user.totpSecretEnc)).validate({ token: code.replace(/\s/g, ''), window: 1 })
  if (delta === null) return false
  const step = Math.floor(Date.now() / 30_000) + delta
  const { count } = await db.user.updateMany({
    where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpLastStep: step },
  })
  return count === 1
}
