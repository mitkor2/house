import 'server-only'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { hmac, hmacValid } from '../crypto'
import { env } from '../env'

/** Private object store. Callers must authorise before handing out signedUrl(). */
export interface Storage {
  put(key: string, data: Buffer, contentType: string): Promise<void>
  get(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
  /** Short-lived link; downloadName forces a download. */
  signedUrl(key: string, opts?: { ttlSec?: number; downloadName?: string }): Promise<string>
}
const TTL = 300
const disposition = (name: string) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`

class S3Storage implements Storage {
  private client = new S3Client({
    endpoint: env().S3_ENDPOINT, region: env().S3_REGION, forcePathStyle: true,
    credentials: { accessKeyId: env().S3_ACCESS_KEY, secretAccessKey: env().S3_SECRET_KEY },
  })
  private Bucket = env().S3_BUCKET
  async put(Key: string, Body: Buffer, ContentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.Bucket, Key, Body, ContentType }))
  }
  async get(Key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.Bucket, Key }))
    return Buffer.from(await r.Body!.transformToByteArray())
  }
  async delete(Key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.Bucket, Key }))
  }
  signedUrl(Key: string, o: { ttlSec?: number; downloadName?: string } = {}) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.Bucket, Key, ResponseContentDisposition: o.downloadName ? disposition(o.downloadName) : undefined }),
      { expiresIn: o.ttlSec ?? TTL },
    )
  }
}

/** Files on disk, served by /api/files with an HMAC-signed, expiring query. Development and tests. */
class LocalStorage implements Storage {
  private root = path.resolve(env().LOCAL_STORAGE_DIR)
  private file(key: string) {
    const p = path.resolve(this.root, key)
    if (!p.startsWith(this.root + path.sep)) throw new Error('bad storage key')
    return p
  }
  async put(key: string, data: Buffer) {
    await mkdir(path.dirname(this.file(key)), { recursive: true })
    await writeFile(this.file(key), data)
  }
  get(key: string) { return readFile(this.file(key)) }
  async delete(key: string) { await rm(this.file(key), { force: true }) }
  stream(key: string) { return createReadStream(this.file(key)) }
  async signedUrl(key: string, o: { ttlSec?: number; downloadName?: string } = {}) {
    const q = new URLSearchParams({ key, exp: String(Math.floor(Date.now() / 1000) + (o.ttlSec ?? TTL)), name: o.downloadName ?? '' })
    q.set('sig', hmac('file', q.toString()))
    return `/api/files?${q}`
  }
}
export function verifyLocalUrl(url: URL): { key: string; disposition: string | null } | null {
  const q = new URLSearchParams(url.searchParams)
  const sig = q.get('sig') ?? ''
  q.delete('sig')
  if (!hmacValid('file', q.toString(), sig) || Number(q.get('exp')) < Date.now() / 1000) return null
  return { key: q.get('key')!, disposition: q.get('name') ? disposition(q.get('name')!) : null }
}
let instance: Storage | undefined
export const storage = () => (instance ??= env().STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage())
