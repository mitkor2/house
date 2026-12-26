import { env } from '@/server/env'
import { storage, verifyLocalUrl } from '@/server/storage'

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }
/** Serves signed links of the local storage driver. S3 links go straight to the bucket. */
export async function GET(req: Request) {
  const file = env().STORAGE_DRIVER === 'local' ? verifyLocalUrl(new URL(req.url)) : null
  if (!file) return new Response('Връзката е изтекла.', { status: 403 })
  const data = await storage().get(file.key).catch(() => null)
  if (!data) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': TYPES[file.key.split('.').at(-1) ?? ''] ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=240',
      ...(file.disposition ? { 'Content-Disposition': file.disposition } : {}),
    },
  })
}
