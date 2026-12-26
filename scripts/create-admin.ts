import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { hashPassword } from '../src/server/auth/password'
import { db } from '../src/server/db'

let muted = false
const output = new Writable({ write(chunk, _enc, done) { if (!muted) process.stdout.write(chunk); done() } })
const rl = createInterface({ input: process.stdin, output, terminal: true })
const name = (await rl.question('Име: ')).trim()
const email = (await rl.question('Имейл: ')).trim().toLowerCase()
process.stdout.write('Парола (поне 12 знака, не се показва): ')
muted = true
const password = await rl.question('')
rl.close()
if (!name || !/^\S+@\S+\.\S+$/.test(email) || password.length < 12) {
  console.error('\nНевалидни данни.')
  process.exitCode = 1
} else {
  await db.user.create({ data: { name, email, passwordHash: await hashPassword(password), roles: { create: { role: 'admin' } } } })
  console.log('\nГотово. При първия вход ще включите двуфакторна защита.')
}
await db.$disconnect()
