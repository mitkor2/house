const MAX_EDGE = 2000

/** Upright JPEG of about 2000 px. The canvas keeps no EXIF, so the location never leaves the phone. */
export async function resizePhoto(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (!bitmap) {
    const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
    throw new Error(
      heic
        ? 'Телефонът записва снимките във формат HEIC, който браузърът не отваря. Изберете „Най-съвместими“ в настройките на камерата и снимайте отново.'
        : 'Файлът не може да се отвори като снимка. Изберете JPEG, PNG или WebP.',
    )
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  try {
    const g = canvas.getContext('2d')
    if (!g) throw new Error('Няма достатъчно памет за снимката. Затворете други приложения и опитайте отново.')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.86))
    if (!blob) throw new Error('Снимката не можа да се обработи. Опитайте отново.')
    return await blob.arrayBuffer()
  } finally {
    bitmap.close()
    // Safari frees canvas memory only when it is emptied.
    canvas.width = canvas.height = 0
  }
}
