import { afterEach, describe, expect, it, vi } from 'vitest'
import { embeddable, fitWithin, shrinkSteps } from './shrink'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBP')

/** `head` padded to a file of `length` bytes. */
const file = (head: Uint8Array, length: number) => {
  const out = new Uint8Array(length)
  out.set(head)
  return out
}

/** A browser whose images decode to `width`×`height`, whose JPEGs are `jpeg` bytes long, and whose pixels are one flat colour below `flatUnder` px wide and noise above. */
function fakeBrowser(width: number, height: number, { jpeg = 10, flatUnder = 0 } = {}) {
  const drawn: { width: number; height: number; matte: boolean }[] = []
  vi.stubGlobal('createImageBitmap', async () => ({ width, height, close() {} }))
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => {
          let matte = false
          return {
            fillRect: () => { matte = true },
            drawImage: () => { drawn.push({ width: canvas.width, height: canvas.height, matte }) },
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const data = new Uint8ClampedArray(w * h * 4)
              if (w >= flatUnder) for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536))
              return { data }
            },
          }
        },
        toBlob: (done: (b: Blob) => void, type: string) => done(new Blob([type === 'image/jpeg' ? file(JPEG, jpeg) as BlobPart : PNG])),
      }
      return canvas
    },
  })
  return drawn
}

afterEach(() => vi.unstubAllGlobals())

describe('Image to PDF sizes', () => {
  it('fits the longest side, keeps the shape and never enlarges', () => {
    expect(fitWithin({ width: 6000, height: 4000 }, 3000)).toEqual({ width: 3000, height: 2000 })
    expect(fitWithin({ width: 4000, height: 6000 }, 1200)).toEqual({ width: 800, height: 1200 })
    expect(fitWithin({ width: 800, height: 600 }, 2000)).toEqual({ width: 800, height: 600 })
    expect(fitWithin({ width: 20000, height: 3 }, 1200)).toEqual({ width: 1200, height: 1 })
  })

  it('shrinks by halves at most, within the canvas area browsers allow', () => {
    expect(shrinkSteps({ width: 6000, height: 4000 }, { width: 1200, height: 800 })).toEqual([
      { width: 4800, height: 3200 },
      { width: 2400, height: 1600 },
      { width: 1200, height: 800 },
    ])
    expect(shrinkSteps({ width: 2100, height: 1400 }, { width: 1200, height: 800 })).toEqual([{ width: 1200, height: 800 }])
    for (const { width, height } of shrinkSteps({ width: 30000, height: 30000 }, { width: 3000, height: 3000 })) expect(width * height).toBeLessThanOrEqual(16_000_000)
  })

  it('leaves PNG and JPEG bytes alone when no size is chosen or they already fit', async () => {
    const drawn = fakeBrowser(1000, 500)
    for (const bytes of [JPEG, PNG]) for (const edge of [null, 1000, 1200]) expect(await embeddable(bytes, edge)).toBe(bytes)
    expect(drawn).toEqual([])
  })

  it('turns WebP into a PNG at full size, keeping its transparency', async () => {
    const drawn = fakeBrowser(1000, 500)
    expect((await embeddable(WEBP, null)).subarray(0, 4)).toEqual(PNG)
    expect((await embeddable(WEBP, 2000)).subarray(0, 4)).toEqual(PNG)
    expect(drawn).toEqual([{ width: 1000, height: 500, matte: false }, { width: 1000, height: 500, matte: false }])
  })

  it('writes a larger image as JPEG on white, or as PNG when that takes less room and the source was not a JPEG', async () => {
    const drawn = fakeBrowser(300, 150)
    expect((await embeddable(file(WEBP, 5000), 200)).subarray(0, 4)).toEqual(JPEG)
    expect(drawn).toEqual([{ width: 200, height: 100, matte: true }])
    fakeBrowser(300, 150, { jpeg: 4000, flatUnder: 201 })
    expect((await embeddable(file(PNG, 5000), 200)).subarray(0, 4)).toEqual(PNG)
    expect(await embeddable(file(PNG, 5000), 200)).toHaveLength(PNG.length)
    expect((await embeddable(file(JPEG, 5000), 200)).subarray(0, 4)).toEqual(JPEG)
  })

  it('keeps the original when the scaled image would take more room', async () => {
    fakeBrowser(300, 150, { jpeg: 6000 })
    const jpeg = file(JPEG, 5000)
    expect(await embeddable(jpeg, 200)).toBe(jpeg)
    // a scan: flat at full size (its own file is no guide), noisy once its edges are greyed
    fakeBrowser(300, 150, { jpeg: 6000 })
    const drawn: string[] = []
    const create = document.createElement as unknown as () => { getContext(): { getImageData(x: number, y: number, w: number, h: number): unknown } }
    vi.stubGlobal('document', {
      createElement: () => {
        const canvas = create()
        const getContext = canvas.getContext
        canvas.getContext = () => ({ ...getContext(), getImageData: (x, y, w, h) => { drawn.push(`${w}x${h}`); return w === 300 ? { data: new Uint8ClampedArray(w * h * 4) } : getContext().getImageData(x, y, w, h) } })
        return canvas
      },
    })
    const scan = file(PNG, 9000)
    expect(await embeddable(scan, 200)).toBe(scan)
    expect(drawn).toEqual(['300x150', '200x100'])
  })
})
