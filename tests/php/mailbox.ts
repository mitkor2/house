import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type Mail = { to: string; subject: string; text: string; html?: string; ics?: { method: string; content: string } }
const dir = () => path.join(process.env.HC_TEST_DIR!, 'mail')
/** What the file driver of PHP wrote, oldest first. */
const read = <T>(kind: string): T[] => (existsSync(dir()) ? readdirSync(dir()).filter((f) => f.includes(`-${kind}-`)).sort().map((f) => JSON.parse(readFileSync(path.join(dir(), f), 'utf8')) as T) : [])
export const mails = () => read<Mail>('mail')
export const sms = () => read<{ to: string; text: string }>('sms')
export const empty = () => rmSync(dir(), { recursive: true, force: true })
/** While `fn` runs the folder is a file, so every message fails to send. */
export async function mailDown<T>(fn: () => Promise<T>): Promise<T> {
  const away = `${dir()}-away`
  mkdirSync(dir(), { recursive: true })
  renameSync(dir(), away)
  writeFileSync(dir(), '')
  try { return await fn() } finally { rmSync(dir()); renameSync(away, dir()) }
}
