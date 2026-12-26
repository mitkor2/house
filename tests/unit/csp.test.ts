import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy, storageOrigin } from '@/domain/csp'

describe('content security policy', () => {
  it('allows no inline or evaluated script in production', () => {
    const script = contentSecurityPolicy({ nonce: 'abc', files: null, dev: false }).split('; ').find((d) => d.startsWith('script-src'))
    expect(script).toBe("script-src 'self' 'nonce-abc'")
  })
  it('lets pictures come from the file store only', () => {
    expect(storageOrigin({ STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://s3.example.eu/base' })).toBe('https://s3.example.eu')
    expect(storageOrigin({ S3_REGION: 'eu-west-1' })).toBe('https://s3.eu-west-1.amazonaws.com')
    expect(storageOrigin({ STORAGE_DRIVER: 'local', S3_ENDPOINT: 'http://localhost:9000' })).toBeNull()
    expect(contentSecurityPolicy({ nonce: 'x', files: 'https://s3.example.eu', dev: false })).toContain("img-src 'self' blob: data: https://s3.example.eu;")
  })
})
