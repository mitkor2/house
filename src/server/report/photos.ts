import 'server-only'
import sharp from 'sharp'
import type { ReportSnapshot } from '@/domain/report/types'
import { photosOf } from '@/domain/report/view'
import { storage } from '../storage'

export type RenderedPhoto = { jpeg: Buffer; width: number; height: number }
export type PhotoMap = Map<string, RenderedPhoto>

/** Print-size copies. A missing file is an error: a report must never quietly lose a picture. */
export async function loadPhotos(s: ReportSnapshot): Promise<PhotoMap> {
  const map: PhotoMap = new Map()
  for (const p of photosOf(s)) {
    const size = p.id === s.plan?.photo.id ? 1800 : 1100
    const { data, info } = await sharp(await storage().get(p.storageKey)).rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 80 }).toBuffer({ resolveWithObject: true })
    map.set(p.id, { jpeg: data, width: info.width, height: info.height })
  }
  return map
}
