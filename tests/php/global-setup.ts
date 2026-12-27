import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * A fresh MariaDB database and a PHP server with several workers, only for this run.
 * HC_TEST_SERVER is a MariaDB address whose user may create databases (default: the container from README).
 */
export default async function setup() {
  const server = new URL(process.env.HC_TEST_SERVER ?? 'mysql://hc:hc@127.0.0.1:3307')
  const name = `hc_test_${process.pid}`
  const sql = (q: string) => execFileSync('php', ['-r', `$p=new PDO($argv[1],$argv[2],$argv[3]);$p->exec($argv[4]);`, `mysql:host=${server.hostname};port=${server.port}`, server.username, server.password, q])
  sql(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4`)
  const port = await new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => done(p)) }) })
  const dir = mkdtempSync(path.join(tmpdir(), 'hc-php-'))
  const env = {
    ...process.env, HC_TEST: 'true', HC_DB_DSN: `mysql:host=${server.hostname};port=${server.port};dbname=${name};charset=utf8mb4`, HC_DB_USER: server.username, HC_DB_PASSWORD: server.password,
    HC_APP_SECRET: process.env.APP_SECRET!, HC_APP_URL: process.env.APP_URL!, HC_SITE_URL: process.env.SITE_URL ?? '', HC_STORAGE_DRIVER: 'local', HC_STORAGE_DIR: path.join(dir, 'storage'), HC_MAIL_DRIVER: 'file', HC_MAIL_DIR: path.join(dir, 'mail'),
    HC_TMP_DIR: path.join(dir, 'tmp'), HC_LOG_FILE: path.join(dir, 'app.log'), HC_CONFIG: '/nonexistent', HC_PUBLIC: path.join(dir, 'public'), PHP_CLI_SERVER_WORKERS: '6',
  }
  execFileSync('php', ['php/bin/migrate.php'], { env, stdio: 'pipe' })
  const php = spawn('php', ['-d', 'memory_limit=512M', '-S', `127.0.0.1:${port}`, 'php/bin/bridge.php'], { env, stdio: 'ignore', detached: true })
  // Tests that start a PHP command themselves (cron) need the same settings.
  Object.assign(process.env, Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('HC_'))), { HC_BRIDGE_PORT: String(port), HC_TEST_URL: `mysql://${server.username}:${server.password}@${server.hostname}:${server.port}/${name}`, HC_TEST_DIR: dir })
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: '{"fn":"domain/units.formatEuro","args":[100]}' }); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
  return () => { try { process.kill(-php.pid!) } catch {} ; sql(`DROP DATABASE \`${name}\``) }
}
