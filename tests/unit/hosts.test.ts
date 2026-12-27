import { describe, expect, it } from 'vitest'
import { otherHost } from '@/domain/hosts'

const app = 'https://app.housecheck.bg'
const site = 'https://housecheck.bg'
describe('one app on two addresses', () => {
  const at = (host: string, path: string) => otherHost(host, path, app, site)
  it('keeps the team on the app address', () => {
    for (const p of ['/admin', '/admin/requests/1', '/engineer', '/review/1', '/login/verify', '/home', '/password']) {
      expect(at('housecheck.bg', p), p).toBe(app + p)
      expect(at('app.housecheck.bg', p), p).toBeNull()
    }
    expect(at('app.housecheck.bg', '/')).toBe(`${app}/home`)
  })
  it('keeps clients on the site', () => {
    for (const p of ['/zayavi', '/primeren-doklad', '/r/token', '/z/token', '/reviewers']) {
      expect(at('app.housecheck.bg', p), p).toBe(site + p)
      expect(at('housecheck.bg', p), p).toBeNull()
    }
    expect(at('housecheck.bg', '/')).toBeNull()
    expect(at('www.housecheck.bg', '/zayavi')).toBe(`${site}/zayavi`)
    expect(at('www.housecheck.bg', '/admin')).toBe(`${app}/admin`)
  })
  it('never moves anyone with one address, and never to an unknown host', () => {
    expect(otherHost('app.housecheck.bg', '/zayavi', app)).toBeNull()
    expect(otherHost('housecheck.bg', '/admin', site, site)).toBeNull()
    expect(at('evil.example', '/admin')).toBeNull()
  })
})
