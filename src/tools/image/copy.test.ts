import { describe, expect, it } from 'vitest'
// @ts-expect-error — plain .mjs helper
import { readText } from '../../../scripts/read-text.mjs'

const page: string = readText('src/tools/image/index.tsx').replace(/\s+/g, ' ')

describe('metadata copy (IMG-3)', () => {
  it('does not promise that no colour profile is written — Chrome’s JPEG/WebP encoders embed sRGB', () => {
    expect(page).not.toMatch(/leaves EXIF, GPS and colour profiles behind/)
    expect(page).toMatch(/may embed a standard sRGB profile/)
  })
})

describe('the compare window', () => {
  it('sits above the site sidebar, which would cover its buttons', () => {
    const layer = (file: string, selector: string) => Number(new RegExp(`\\n\\.${selector} \\{[^}]*?z-index: (\\d+)`).exec(readText(file))?.[1])
    const sidebar = layer('src/shell/theme.css', 'tool-sidebar')
    expect(sidebar).toBeGreaterThan(0)
    expect(layer('src/tools/image/image.css', 'image-compare-backdrop')).toBeGreaterThan(sidebar)
  })
})
