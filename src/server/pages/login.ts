import 'server-only'
import { encryptTotp, newTotpSecret, totpUri } from '../auth/totp'
import { decrypt } from '../crypto'
import { db } from '../db'

/** What the authenticator application needs. Call only for a pending session whose person has no second factor yet. */
export async function enrolment(userId: string): Promise<{ secret: string; uri: string }> {
  // Only the first render writes a secret; parallel renders then read the same one.
  await db.user.updateMany({ where: { id: userId, totpSecretEnc: null }, data: { totpSecretEnc: encryptTotp(newTotpSecret()) } })
  const { totpSecretEnc, email } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecretEnc: true, email: true } })
  const secret = decrypt(totpSecretEnc!)
  return { secret, uri: totpUri(secret, email) }
}
