import { afterEach, describe, expect, it, vi } from 'vitest'
import { embeddable, fitWithin, shrinkSteps } from './shrink'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBP')

/** A browser whose images decode to `width`×`height` and whose encoders write files of the given lengths. */
function fakeBrowser(width: number, height: number, lengths = { jpeg: 10, png: 100 }) {
  const drawn: { width: number; height: number; matte: boolean }[] = []
  vi.stubGlobal('createImageBitmap', async () => ({ width, height, close() {} }))
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => {
          let matte = false
          return { fillRect: () => { matte = true }, drawImage: () => { drawn.push({ width: canvas.width, height: canvas.height, matte }) } }
        },
        toBlob: (done: (b: Blob) => void, type: string) => {
          const jpeg = type === 'image/jpeg'
          const head = jpeg ? JPEG : PNG
          done(new Blob([head, new Uint8Array((jpeg ? lengths.jpeg : lengths.png) - head.length)]))
        },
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

  it('writes a larger image as JPEG on white, or as PNG when that is smaller and the source was not a JPEG', async () => {
    const drawn = fakeBrowser(3000, 1500)
    expect((await embeddable(PNG, 2000)).subarray(0, 4)).toEqual(JPEG)
    expect(drawn).toEqual([{ width: 2000, height: 1000, matte: true }])
    fakeBrowser(3000, 1500, { jpeg: 100, png: 10 })
    expect((await embeddable(PNG, 2000)).subarray(0, 4)).toEqual(PNG)
    expect((await embeddable(JPEG, 2000)).subarray(0, 4)).toEqual(JPEG)
  })
})
