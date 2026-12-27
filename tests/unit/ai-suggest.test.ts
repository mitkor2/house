import { describe, expect, it, vi } from 'vitest'

const settings = { ai: false }
vi.mock('@/server/settings', () => ({ getSetting: async () => settings.ai }))
const { buildSuggestionPayload, suggestText } = await import('@/server/ai/suggest')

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
