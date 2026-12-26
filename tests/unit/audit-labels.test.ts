import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACTION_LABEL, auditDetails } from '@/app/admin/settings/audit/labels'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? (f === 'generated' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : []
})

describe('audit log labels', () => {
  it('names every action that the code writes', () => {
    const used = new Set(files('src').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/action: ([^,\n]*)/g)].flatMap((m) => [...m[1]!.matchAll(/'([a-z]+\.[a-z_]+)'/g)].map((x) => x[1]!))))
    expect(used.size).toBeGreaterThan(30)
    expect([...used].filter((a) => !ACTION_LABEL[a])).toEqual([])
  })
  it('shows words, never codes or ids', () => {
    expect(auditDetails('request', 'x', { from: 'approved', to: 'sent' })).toEqual(['Одобрен доклад → Изпратен доклад'])
    expect(auditDetails('user', 'x', { fields: ['feeCents', 'roles'] })).toEqual(['Променено: възнаграждение, роли'])
    expect(auditDetails('appointment', 'x', { requestId: 'a', engineerId: 'b' })).toEqual([])
    expect(auditDetails('setting', 'teamEmail', {})).toEqual(['имейл на екипа'])
  })
})
