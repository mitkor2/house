/**
 * The hosting copy runs on MariaDB. prisma/schema.prisma stays the only description of the data; this derives from it
 *  - prisma/mysql/schema.prisma  (client for the tests, and the DDL in php/migrations/001_init.sql)
 *  - php/src/core/schema.php     (column names and types for the PHP query helper)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const LONG = new Set(['body', 'note', 'text', 'observed', 'recommendation', 'summary', 'returnNote', 'clientNote', 'internalNote', 'error', 'severityReason', 'dismissedReason', 'noPhotoReason', 'title', 'caption', 'listingUrl', 'cancelReason', 'reason', 'parkingNote', 'accessPerson', 'address', 'measurement', 'contact', 'subject', 'audience', 'totpSecretEnc', 'value', 'place', 'passwordHash', 'specialist', 'device', 'unit'])
const src = readFileSync('prisma/schema.prisma', 'utf8')
const models: Record<string, { table: string; cols: Record<string, [string, string]> }> = {}
let out = '// Generated from ../schema.prisma by `npm run php:schema`. Do not edit.\n'
let model: { table: string; cols: Record<string, [string, string]> } | null = null
let name = ''
for (const line of src.split('\n')) {
  let l = line.replace('provider = "postgresql"', 'provider = "mysql"').replace('"../src/generated/prisma"', '"../../src/generated/prisma-mysql"')
  const open = /^model (\w+) \{/.exec(line)
  if (open) { name = open[1]!; model = { table: name, cols: {} } }
  const f = model && /^\s+(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(line)
  if (f && model) {
    const [, field, type, list, , rest] = f as unknown as string[]
    const scalar = ['String', 'Int', 'Boolean', 'DateTime', 'Json', 'Float', 'BigInt'].includes(type!) || (/^(RoleName|PackageLevel|PropertyType|BuildStage|RequestStatus|CallOutcome|AppointmentStatus|Severity|FindingDue|LinkKind|MessageChannel|MessageStatus)$/.test(type!))
    if (scalar) {
      const col = /(?<!@)@map\("(\w+)"\)/.exec(rest!)?.[1] ?? field!
      const isId = /@db\.Uuid/.test(rest!)
      const date = /@db\.Date\b/.test(rest!)
      const t = list ? 'json' : type === 'Json' ? 'json' : type === 'Boolean' ? 'bool' : type === 'DateTime' ? (date ? 'date' : 'datetime') : type === 'Int' || type === 'BigInt' ? 'int' : type === 'Float' ? 'float' : 'string'
      model.cols[field!] = [col, t]
      l = l.replace('@db.Uuid', '@db.Char(36)').replace('@db.Timestamptz', '@db.DateTime(3)')
      if (list) l = l.replace(`${type}[]`, 'Json').replace('@default([])', '@default("[]")')
      else if (type === 'String' && LONG.has(field!) && !isId) l += ' @db.Text'
      // On MariaDB "false when nothing matched" values have to survive as text.
    }
  }
  const map = model && /@@map\("(\w+)"\)/.exec(line)
  if (map && model) model.table = map[1]!
  if (line === '}' && model) { models[name] = model; model = null }
  out += l + '\n'
}
mkdirSync('prisma/mysql', { recursive: true })
mkdirSync('php/src/core', { recursive: true })
mkdirSync('php/migrations', { recursive: true })
writeFileSync('prisma/mysql/schema.prisma', out)
const php = Object.values(models).map((m) => `  '${m.table}' => [${Object.entries(m.cols).map(([k, [c, t]]) => `'${k}' => ['${c}', '${t}']`).join(', ')}],`).join('\n')
writeFileSync('php/src/core/schema.php', `<?php\n// Generated from prisma/schema.prisma by \`npm run php:schema\`. table => [field => [column, type]]\nreturn [\n${php}\n];\n`)
const ddl = execFileSync('npx', ['prisma', 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/mysql/schema.prisma', '--script'], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'mysql://x:x@localhost:3306/x' } })
if (process.argv.includes('--init')) writeFileSync('php/migrations/001_init.sql', ddl.replaceAll(' DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', ' ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin'))
