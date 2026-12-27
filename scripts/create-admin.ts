import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { fullRoles } from '../src/domain/workflow'
import { hashPassword } from '../src/server/auth/password'
import { db } from '../src/server/db'

// Unattended install: a temporary password, which has to be changed at the first sign-in.
const { ADMIN_EMAIL, ADMIN_NAME, ADMIN_TEMP_PASSWORD } = process.env
const isEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s)
if (ADMIN_EMAIL && ADMIN_TEMP_PASSWORD) {
  if (!isEmail(ADMIN_EMAIL.trim())) throw new Error('ADMIN_EMAIL: not an e-mail address')
  if (ADMIN_TEMP_PASSWORD.length < 12) throw new Error('ADMIN_TEMP_PASSWORD: at least 12 characters')
  if (!/^\S+@\S+\.\S+$/.test(ADMIN_EMAIL.trim())) throw new Error('ADMIN_EMAIL: not an e-mail address')
  if (await db.role.count({ where: { role: 'admin' } })) console.log('Вече има админ, нищо не е променено.')
  else {
    await db.user.create({ data: { name: ADMIN_NAME || 'Админ', email: ADMIN_EMAIL.trim().toLowerCase(), passwordHash: await hashPassword(ADMIN_TEMP_PASSWORD), mustChangePassword: true, roles: { create: fullRoles(['admin']).map((role) => ({ role })) } } })
    console.log('Админът е създаден.')
  }
  await db.$disconnect()
  process.exit()
}
let muted = false
const output = new Writable({ write(chunk, _enc, done) { if (!muted) process.stdout.write(chunk); done() } })
const rl = createInterface({ input: process.stdin, output, terminal: true })
const name = (await rl.question('Име: ')).trim()
const email = (await rl.question('Имейл: ')).trim().toLowerCase()
process.stdout.write('Парола (поне 12 знака, не се показва): ')
muted = true
const password = await rl.question('')
rl.close()
if (!name || !isEmail(email) || password.length < 12) {
  console.error('\nНевалидни данни.')
  process.exitCode = 1
} else {
  await db.user.create({ data: { name, email, passwordHash: await hashPassword(password), roles: { create: fullRoles(['admin']).map((role) => ({ role })) } } })
  console.log('\nГотово. При първия вход ще включите двуфакторна защита.')
}
await db.$disconnect()
