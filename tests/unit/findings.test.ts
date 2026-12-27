import { describe, expect, it } from 'vitest'
import { countSentences, FORBIDDEN_WORDS, formatAnswer, sortFindings } from '@/domain/findings'
import type { Item } from '@/domain/checklist/types'

describe('summary', () => {
  it('counts sentences the way a reader does', () => {
    expect(countSentences('')).toBe(0)
    expect(countSentences('Жилището е в добро състояние')).toBe(1)
    expect(countSentences('Височината е 2,51 м. Площта е 62,00 кв.м. Има теч!')).toBe(3)
    expect(countSentences('Огледът е на ул. Примерна. Направи го инж. Тестов.')).toBe(2)
    expect(countSentences('Едно. Две? Три… Четири.')).toBe(4)
    expect(countSentences('Първи ред\nВтори ред')).toBe(2)
  })
  it('knows the words that never reach a client', () => {
    for (const s of ['Сертифицирани сме', 'Ние гарантираме', 'патентована система']) expect(FORBIDDEN_WORDS.test(s)).toBe(true)
    for (const s of ['Сертификат за енергийна ефективност', 'гаранционен срок']) expect(FORBIDDEN_WORDS.test(s)).toBe(false)
  })
})
describe('presentation', () => {
  it('orders red, yellow, then notes', () => {
    const f = (id: string, severity: 'red' | 'yellow' | 'info', sortOrder: number) => ({ id, severity, sortOrder })
    expect(sortFindings([f('a', 'info', 0), f('b', 'yellow', 1), f('c', 'red', 9), f('d', 'red', 2)]).map((x) => x.id)).toEqual(['d', 'c', 'b', 'a'])
  })
  it('formats answers with units and project values', () => {
    const item = (o: Partial<Item>) => ({ key: 'k', label: 'Л (м)', type: 'number', ...o }) as Item
    expect(formatAnswer(item({}), { t: 'number', fact: 880 })).toBe('0,88 м')
    expect(formatAnswer(item({ label: 'Отстояние (см)' }), { t: 'number', fact: 120 })).toBe('12 см')
    expect(formatAnswer(item({ label: 'Обща площ (кв.м)' }), { t: 'number', fact: 6251, project: 6200 })).toBe('62,51 кв.м, по проект 62,00 кв.м'.replace('62,00', '62'))
    expect(formatAnswer(item({ type: 'dimensions' }), { t: 'dimensions', fact: { length: 4000, height: 2510 } })).toBe('4,00 м × ? × 2,51 м')
    expect(formatAnswer(item({}), { t: 'not_checked', reason: 'no_device' })).toBe('Не е проверено: няма уред')
    expect(formatAnswer(item({}), undefined)).toBe('Без отговор')
  })
})
