import { expect, it } from 'vitest'
import { annotationGeometry } from '../../src/domain/annotations'
import { FORBIDDEN_WORDS } from '../../src/domain/findings'
import { LOCKED_RED_RULES, NEEDS_FURTHER_CHECK } from '../../src/domain/rules'
import { NO_PHRASES } from '../../src/domain/rules/phrases'
import * as sync from '../../src/domain/sync'
import { STATUS_LABEL } from '../../src/domain/labels'
import { ENGINEER_EDITS } from '../../src/domain/workflow'
import { callSync } from './bridge'

it('PHP has the same sentences and limits as TypeScript', () => {
  expect(callSync('domain/rules/phrases.NO_PHRASES')).toEqual(NO_PHRASES)
  expect(callSync('domain/rules.LOCKED_RED_RULES')).toEqual(LOCKED_RED_RULES)
  expect(callSync('domain/rules.NEEDS_FURTHER_CHECK')).toBe(NEEDS_FURTHER_CHECK)
  expect(callSync('domain/findings.FORBIDDEN_WORDS')).toBe(`/${FORBIDDEN_WORDS.source}/iu`)
  expect(callSync('domain/workflow.ENGINEER_EDITS')).toEqual(ENGINEER_EDITS)
  for (const k of ['EDITABLE', 'ACCEPTS_SETUP', 'MAX_SYNC_BODY', 'MAX_SYNC_OPS', 'MAX_PHOTO_BYTES'] as const) expect(callSync(`domain/sync.${k}`), k).toEqual(sync[k])
  for (const s of Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]) expect(callSync('domain/sync.lockedMessage', s)).toBe(sync.lockedMessage(s))
})
it('marks have the same shape on screen and in the printed copy', () => {
  for (const type of ['arrow', 'circle'] as const) {
    const mark = { type, x1: 0.75, y1: 0.5, x2: 0.25, y2: 0.2 }
    const php = callSync('domain/annotations.annotationGeometry', mark, 1000, 400) as { lines?: number[][] }
    const ts = annotationGeometry(mark, 1000, 400)
    if (ts.type === 'circle') { for (const [k, v] of Object.entries(ts)) expect(typeof v === 'number' ? Math.abs(v - (php as Record<string, number>)[k]!) < 1e-6 : v === (php as Record<string, unknown>)[k], k).toBe(true); continue }
    const numbers = ts.path.match(/[\d.]+/g)!.map(Number)
    const [shaft, a, b] = php.lines! as [number[], number[], number[]]
    ;[...shaft, a[0]!, a[1]!, a[2]!, a[3]!, b[0]!, b[1]!].forEach((n, i) => expect(n).toBeCloseTo(numbers[i]!, 0))
  }
})
