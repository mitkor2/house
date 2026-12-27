import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { Checklist } from '@/domain/checklist/types'
import type { Annotation } from '@/domain/sync'
import { audit } from '../audit'
import type { SessionUser } from '../auth/session'
import { sha256 } from '../crypto'
import { db, violates, type Tx } from '../db'
import { AppError, notFound } from '../errors'
import { storage } from '../storage'
import { assertEditable, assertTarget, holds, lockStatus, requireOwnInspection, requireViewer } from './access'
import { annotationsSvg } from './annotation-svg'
import { photoMetaSchema } from './schema'

const MAX_PIXELS = 50_000_000
const REPORT_EDGE = 2000
const badImage = () => new AppError(415, 'Файлът не е снимка във формат JPEG, PNG или WebP, или е повреден.', 'bad_image')

/** Decided by the first bytes, before any decoder sees the file. */
function sniff(b: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (b.length > 12) {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  }
  return null
}

/** Decodes the whole picture and returns an upright copy without EXIF, GPS or any other metadata. */
export async function cleanCopy(data: Buffer): Promise<{ ext: string; report: Buffer; width: number; height: number }> {
  const type = sniff(data)
  if (!type) throw badImage()
  try {
    const { data: report, info } = await sharp(data, { limitInputPixels: MAX_PIXELS, failOn: 'error' })
      .autoOrient()
      .resize({ width: REPORT_EDGE, height: REPORT_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })
    return { ext: type === 'jpeg' ? 'jpg' : type, report, width: info.width, height: info.height }
  } catch {
    throw badImage()
  }
}
const drawOn = (report: Buffer, width: number, height: number, a: Annotation[]) =>
  sharp(report).composite([{ input: Buffer.from(annotationsSvg(a, width, height)) }]).jpeg({ quality: 86 }).toBuffer()

const folder = (inspectionId: string, photoId: string) => `inspections/${inspectionId}/photos/${photoId}`

/** Points belong to one drawing; another drawing starts empty. */
export async function switchPlan(tx: Tx, inspectionId: string, planPhotoId: string | null) {
  await tx.finding.updateMany({ where: { inspectionId, planX: { not: null } }, data: { planX: null, planY: null } })
  await tx.inspection.update({ where: { id: inspectionId }, data: { planPhotoId } })
}

/** Idempotent by the device-made photo id. */
export async function uploadPhoto(inspectionId: string, user: SessionUser, meta: unknown, data: Buffer): Promise<{ id: string }> {
  const { requestId } = await requireOwnInspection(inspectionId, user)
  const m = photoMetaSchema.parse(meta)
  const sha = sha256(data)
  const known = async () => {
    const p = await db.photo.findUnique({ where: { id: m.id }, select: { inspectionId: true, sha256: true } })
    if (p && (p.inspectionId !== inspectionId || p.sha256 !== sha)) throw new AppError(422, 'Снимката не е приета: номерът ѝ вече е зает.', 'invalid')
    return p !== null
  }
  if (await known()) return { id: m.id }
  const inspection = await db.inspection.findUniqueOrThrow({
    where: { id: inspectionId }, select: { request: { select: { status: true } }, checklistVersion: { select: { content: true } } },
  })
  assertEditable(inspection.request.status)
  const checklist = inspection.checklistVersion.content as unknown as Checklist
  await assertTarget(db, checklist, inspectionId, m.scope, m.questionKey)

  const { ext, report, width, height } = await cleanCopy(data)
  const dir = folder(inspectionId, m.id)
  const originalKey = `${dir}/original.${ext}`
  const reportKey = `${dir}/report.jpg`
  const annotatedKey = m.annotations.length ? `${dir}/annotated-${sha.slice(0, 12)}.jpg` : null
  await storage().put(originalKey, data, `image/${ext === 'jpg' ? 'jpeg' : ext}`)
  await storage().put(reportKey, report, 'image/jpeg')
  if (annotatedKey) await storage().put(annotatedKey, await drawOn(report, width, height, m.annotations), 'image/jpeg')
  try {
    await db.$transaction(async (tx) => {
      assertEditable(await lockStatus(tx, requestId))
      if (!(await holds(tx, inspectionId, user.id))) throw notFound()
      await tx.photo.create({
        data: {
          id: m.id, inspectionId, scope: m.scope, questionKey: m.questionKey, entryId: m.entryId, kind: m.kind, caption: m.caption, annotations: m.annotations,
          originalKey, reportKey, annotatedKey, width, height, sizeBytes: data.length, sha256: sha,
          takenAt: new Date(Math.min(Date.parse(m.takenAt), Date.now())),
        },
      })
      if (m.kind === 'plan') await switchPlan(tx, inspectionId, m.id)
    })
  } catch (e) {
    // The same photo arrived twice at once: the files are identical, the first row stands.
    if (!(violates(e, 'photos_pkey') || (e as { code?: string }).code === 'P2002') || !(await known())) throw e
  }
  return { id: m.id }
}

/** Draws the marks on the clean copy. undefined = no such photo here yet; null = marks removed. */
export async function renderAnnotated(inspectionId: string, photoId: string, annotations: Annotation[]): Promise<string | null | undefined> {
  const p = await db.photo.findFirst({ where: { id: photoId, inspectionId }, select: { reportKey: true, width: true, height: true } })
  if (!p) return undefined
  if (!annotations.length) return null
  // Always a new file: an approved report may already print the earlier copy.
  const key = `${folder(inspectionId, photoId)}/annotated-${randomUUID()}.jpg`
  await storage().put(key, await drawOn(await storage().get(p.reportKey), p.width, p.height, annotations), 'image/jpeg')
  return key
}
export async function savePhotoEdit(
  tx: Tx, inspectionId: string, photoId: string, edit: { caption?: string | null; annotations?: Annotation[]; annotatedKey?: string | null },
): Promise<boolean> {
  // Marks without a drawn copy: the photo row appeared after rendering was attempted. Try again as a whole.
  if (edit.annotations && edit.annotatedKey === undefined) return false
  const { count } = await tx.photo.updateMany({
    where: { id: photoId, inspectionId },
    data: { caption: edit.caption, ...(edit.annotations ? { annotations: edit.annotations, annotatedKey: edit.annotatedKey } : {}) },
  })
  return count > 0
}
/** Soft: files and row stay. False when there is nothing to remove. */
export async function removePhoto(tx: Tx, inspectionId: string, photoId: string): Promise<boolean> {
  const { count } = await tx.photo.updateMany({ where: { id: photoId, inspectionId, deletedAt: null }, data: { deletedAt: new Date() } })
  if (!count) return false
  const i = await tx.inspection.findUnique({ where: { id: inspectionId }, select: { planPhotoId: true } })
  if (i?.planPhotoId === photoId) {
    const previous = await tx.photo.findFirst({ where: { inspectionId, kind: 'plan', deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true } })
    await switchPlan(tx, inspectionId, previous?.id ?? null)
  }
  return true
}

export type PhotoVariant = 'view' | 'report' | 'original'
/** Short-lived link. view = with the marks when there are any; report = clean copy without marks. */
export async function photoUrl(inspectionId: string, photoId: string, user: SessionUser, variant: PhotoVariant): Promise<string> {
  await requireViewer(inspectionId, user)
  const p = await db.photo.findFirst({ where: { id: photoId, inspectionId, deletedAt: null }, select: { originalKey: true, reportKey: true, annotatedKey: true } })
  if (!p) throw notFound()
  if (variant === 'original') {
    await audit({ actorId: user.id, action: 'photo.original', entity: 'photo', entityId: photoId })
    return storage().signedUrl(p.originalKey)
  }
  return storage().signedUrl(variant === 'report' ? p.reportKey : p.annotatedKey ?? p.reportKey)
}
