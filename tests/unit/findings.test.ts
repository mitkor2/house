import { describe, expect, it, vi } from 'vitest'
import { countSentences, FORBIDDEN_WORDS, formatAnswer, sortFindings } from '@/domain/findings'
import type { Item } from '@/domain/checklist/types'

const settings = { ai: false }
vi.mock('@/server/settings', () => ({ getSetting: async () => settings.ai }))
const { buildSuggestionPayload, suggestText } = await import('@/server/ai/suggest')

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
describe('AI text suggestions', () => {
  const finding = {
    title: 'Теч', observed: 'Има теч при Мария Примерова на ул. Тестова 5, тел. 0877 190 023.', measurement: '22 %', severity: 'red' as const,
    note: 'Пишете на maria@example.com или +359877190023, https://imot.example/1. Примерова каза, че в кв. Лозенец е влажно. Височина 2,51 м.',
  }
  it('sends no name, phone, e-mail, link or address', () => {
    const p = buildSuggestionPayload(finding, ['Мария Примерова', '+359877190023', 'ул. Тестова 5, вх. Б', null])
    const text = JSON.stringify(p)
    expect(text).not.toMatch(/Мари|Примеров|0877|190|maria|example|Тестова|Лозенец/)
    expect(text).toContain('Височина 2,51 м')
    expect(Object.keys(p).sort()).toEqual(['level', 'measurement', 'note', 'observed', 'title'])
  })
  it('does nothing when off, and says clearly that no provider is set up when on', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const p = buildSuggestionPayload(finding, [])
    expect((await suggestText(p)).status).toBe('off')
    settings.ai = true
    expect(await suggestText(p)).toMatchObject({ status: 'not_configured', message: expect.stringContaining('не е настроена') })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
