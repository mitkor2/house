/** Stands in for src/server/storage in tests against PHP: PHP's own store, with file contents in base64. */
import { call } from './bridge'

const run = (method: string, ...args: unknown[]) => call(`storage:${method}`, ...args)
export const storage = () => ({
  put: async (key: string, data: Buffer, type: string) => { await run('put', key, data.toString('base64'), type) },
  get: async (key: string) => Buffer.from((await run('get', key)) as string, 'base64'),
  delete: async (key: string) => { await run('delete', key) },
  deletePrefix: async (prefix: string) => { await run('deletePrefix', prefix) },
  signedUrl: (key: string, o: { ttlSec?: number; downloadName?: string } = {}) => run('signedUrl', key, o.ttlSec ?? 300, o.downloadName ?? null) as Promise<string>,
})
