// Pads the untouched brand mark onto square canvases. Run: node scripts/make-icons.mjs
import sharp from 'sharp'

const icons = [['icon-192', 192, 0.84], ['icon-512', 512, 0.84], ['maskable-512', 512, 0.6], ['apple-touch-icon', 180, 0.76]]
for (const [name, size, share] of icons) {
  const mark = await sharp('brand/mark.png').resize({ width: Math.round(size * share), height: Math.round(size * share), fit: 'inside' }).toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: '#ffffff' } }).composite([{ input: mark, gravity: 'centre' }]).flatten({ background: '#ffffff' }).png().toFile(`public/icons/${name}.png`)
}
