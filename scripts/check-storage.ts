import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { storage } from '../src/server/storage'

/** Writes, opens by link and deletes one file, so a wrong key stops the installation and not the first inspection. */
const folder = `check/${randomUUID()}/`
const text = 'house check'
try {
  await storage().put(`${folder}test.txt`, Buffer.from(text), 'text/plain')
  if ((await storage().get(`${folder}test.txt`)).toString() !== text) throw new Error('read back something else')
  const url = await storage().signedUrl(`${folder}test.txt`)
  if (url.startsWith('http')) {
    const r = await fetch(url)
    if (!r.ok || (await r.text()) !== text) throw new Error(`link answered ${r.status}`)
  }
  await storage().deletePrefix(folder)
  const left = await storage().get(`${folder}test.txt`).then(() => true, () => false)
  if (left) throw new Error('the file was not deleted')
  console.log('Хранилището за файлове работи.')
} catch (e) {
  console.error(`Хранилището за файлове не работи: ${e instanceof Error ? `${e.name}: ${e.message}` : 'грешка'}`)
  process.exit(1)
}
