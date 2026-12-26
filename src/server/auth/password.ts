import 'server-only'
import { hash, verify } from '@node-rs/argon2'

const OPTIONS = { algorithm: 2 /* Argon2id */, memoryCost: 19_456, timeCost: 2, parallelism: 1 }
export const hashPassword = (password: string) => hash(password, OPTIONS)
let dummy: Promise<string> | undefined
/** Takes the same time for unknown users, so accounts cannot be enumerated. */
export async function verifyPassword(stored: string | null, password: string): Promise<boolean> {
  const ok = await verify(stored ?? (await (dummy ??= hashPassword('no-such-user'))), password)
  return stored !== null && ok
}
