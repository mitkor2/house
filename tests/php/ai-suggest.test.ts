import { describe, expect, it } from 'vitest'
import { buildSuggestionPayload as node } from '../../src/server/ai/suggest'
import { call } from './bridge'

/** Twin of tests/unit/ai-suggest.test.ts, which mocks the settings. PHP has no code that opens a connection here. */
describe('AI text suggestions (PHP)', () => {
  const finding = {
    title: 'Теч', observed: 'Има теч при Мария Примерова на ул. Тестова 5, тел. 0877 190 023.', measurement: '22 %', severity: 'red' as const,
    note: 'Пишете на maria@example.com или +359877190023, https://imot.example/1. Примерова каза, че в кв. Лозенец е влажно. Височина 2,51 м.',
  }
  const payload = (f: object, known: (string | null)[]) => call('server/ai/suggest.buildSuggestionPayload', f, known) as Promise<Record<string, unknown>>
  it('sends no name, phone, e-mail, link or address, exactly as the Node server', async () => {
    const known = ['Мария Примерова', '+359877190023', 'ул. Тестова 5, вх. Б', null]
    const p = await payload(finding, known)
    const text = JSON.stringify(p)
    expect(text).not.toMatch(/Мари|Примеров|0877|190|maria|example|Тестова|Лозенец/)
    expect(text).toContain('Височина 2,51 м')
    expect(Object.keys(p).sort()).toEqual(['level', 'measurement', 'note', 'observed', 'title'])
    expect(p).toEqual(node(finding, known))
    const odd = { ...finding, observed: 'тел0877190023, д0877 190 023, ЖК Младост 3, жк.Дружба бл. 5; www.х.бг/а (02) 123-45-67; 12 м² и 1,25', note: null, measurement: null }
    expect(await payload(odd, [])).toEqual(node(odd, []))
  })
  it('does nothing when off, and says clearly that no provider is set up when on', async () => {
    const p = await payload(finding, [])
    expect(await call('server/ai/suggest.suggestText', p)).toMatchObject({ status: 'off' })
    await call('server/settings.setSetting', 'aiSuggestions', true)
    expect(await call('server/ai/suggest.suggestText', p)).toMatchObject({ status: 'not_configured', message: expect.stringContaining('не е настроена') })
  })
})
