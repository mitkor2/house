import { describe, expect, it } from 'vitest'
import { callSync } from './bridge'

/** Twin of tests/unit/csp.test.ts: the hosting copy has no inline scripts, so there is no nonce. */
describe('content security policy (PHP)', () => {
  const policy = (files: string | null) => callSync('domain/csp.contentSecurityPolicy', { files }) as string
  const origin = (e: object) => callSync('domain/csp.storageOrigin', e)
  it('allows no inline or evaluated script', () => expect(policy(null).split('; ').find((d) => d.startsWith('script-src'))).toBe("script-src 'self'"))
  it('lets pictures come from the file store only', () => {
    expect(origin({ STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://s3.example.eu/base' })).toBe('https://s3.example.eu')
    expect(origin({ S3_REGION: 'eu-west-1' })).toBe('https://s3.eu-west-1.amazonaws.com')
    expect(origin({ STORAGE_DRIVER: 'local', S3_ENDPOINT: 'http://localhost:9000' })).toBeNull()
    expect(policy('https://s3.example.eu')).toContain("img-src 'self' blob: data: https://s3.example.eu;")
  })
})
