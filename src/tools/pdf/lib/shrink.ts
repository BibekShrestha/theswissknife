/**
 * Image to PDF's screen side: everything that needs a canvas, so it runs
 * before the worker sees the files. No pdf-lib here.
 */
import { imageKind } from '../ops/imagekind'

/** The longest side an image may keep, in pixels; null leaves it alone. */
export const IMAGE_SIZES: { value: number | null; label: string }[] = [
  { value: null, label: 'Original' },
  { value: 3000, label: 'Large · 3000 px' },
  { value: 2000, label: 'Medium · 2000 px' },
  { value: 1200, label: 'Small · 1200 px' },
]

const JPEG_QUALITY = 0.85
/** Safari's canvases silently come back empty past ~16 megapixels. */
const MAX_CANVAS_AREA = 16_000_000

export interface Size {
  width: number
  height: number
}

/** `size` scaled down so its longest side is at most `edge`; never up. */
export function fitWithin({ width, height }: Size, edge: number): Size {
  const k = Math.min(1, edge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/**
 * The sizes to draw on the way from `from` down to `to`, ending with `to`.
 * One big step skips source pixels and leaves jagged edges in some browsers,
 * so each is at most a halving, as far as canvas sizes allow.
 */
export function shrinkSteps(from: Size, to: Size): Size[] {
  const steps = [to]
  for (;;) {
    const next = { width: steps[0].width * 2, height: steps[0].height * 2 }
    if (next.width >= from.width || next.height >= from.height || next.width * next.height > MAX_CANVAS_AREA) return steps
    steps.unshift(next)
  }
}

function paint(source: ImageBitmap | HTMLCanvasElement, { width, height }: Size, matte: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  if (matte) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
  }
  ctx.drawImage(source, 0, 0, width, height)
  return canvas
}

const release = (canvas: HTMLCanvasElement) => {
  canvas.width = 0
  canvas.height = 0
}

async function encode(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY))
  if (!blob) throw new Error('canvas could not encode the image')
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * The bytes these pixels take inside the PDF as a PNG: pdf-lib unpacks PNGs
 * and deflates the plain RGB again, which can be half the file's own size
 * (a black-and-white scan) or several times it.
 */
async function pngCost(canvas: HTMLCanvasElement): Promise<number> {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  const rgb = new Uint8Array((data.length / 4) * 3)
  for (let from = 0, to = 0; from < data.length; from += 4) {
    rgb[to++] = data[from]
    rgb[to++] = data[from + 1]
    rgb[to++] = data[from + 2]
  }
  const reader = new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate')).getReader()
  let size = 0
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) size += chunk.value.length
  return size
}

/**
 * Bytes pdf-lib can embed, with the longest side at most `edge` pixels.
 *
 * An image that already fits is not re-encoded: PNG and JPEG pass through
 * untouched, anything else (WebP) becomes a lossless PNG. A larger one is
 * drawn upright (the browser applies EXIF orientation) on white, the colour
 * of the page it lands on, and saved as JPEG or, when the source was not a
 * JPEG, as PNG if that takes less room in the PDF, as it does for flat
 * screenshots. If the original takes less room than both it is kept: scaling
 * a black-and-white scan greys its edges and can triple it.
 */
export async function embeddable(bytes: Uint8Array, edge: number | null): Promise<Uint8Array> {
  const kind = imageKind(bytes)
  if (kind !== 'other' && edge === null) return bytes
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]), { imageOrientation: 'from-image' })
  let canvas: HTMLCanvasElement | null = null
  try {
    const target = edge === null ? bitmap : fitWithin(bitmap, edge)
    const fits = target.width === bitmap.width && target.height === bitmap.height
    if (fits) {
      if (kind !== 'other') return bytes
      canvas = paint(bitmap, target, false)
      return await encode(canvas, 'image/png')
    }
    let original = bytes.length
    if (kind === 'png' && bitmap.width * bitmap.height <= MAX_CANVAS_AREA) {
      canvas = paint(bitmap, bitmap, true)
      original = await pngCost(canvas)
      release(canvas)
      canvas = null
    }
    for (const size of shrinkSteps(bitmap, target)) {
      const next = paint(canvas ?? bitmap, size, true)
      if (canvas) release(canvas)
      canvas = next
    }
    const jpeg = await encode(canvas!, 'image/jpeg')
    const png = kind === 'jpeg' ? Infinity : await pngCost(canvas!)
    if (kind !== 'other' && original <= Math.min(jpeg.length, png)) return bytes
    return png <= jpeg.length ? await encode(canvas!, 'image/png') : jpeg
  } finally {
    bitmap.close()
    if (canvas) release(canvas)
  }
}
