import { describe, expect, it } from 'vitest'
// @ts-expect-error — plain .mjs helper (Vitest empties CSS imports, so read from disk)
import { readText } from '../../scripts/read-text.mjs'

const css: string = readText('src/shell/theme.css')

const declarations = (block: string) => block.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('--') || line.startsWith('color-scheme'))

describe('theme.css', () => {
  it('keeps the OS-dark fallback identical to the chosen dark theme', () => {
    const chosen = /:root\[data-theme='dark'\] \{\n([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    const fallback = /@media \(prefers-color-scheme: dark\) \{\n {2}:root:not\(\[data-theme\]\) \{\n([\s\S]*?)\n {2}\}/.exec(css)?.[1] ?? ''
    expect(declarations(chosen).length).toBeGreaterThan(20)
    expect(declarations(fallback)).toEqual(declarations(chosen))
  })

  it.each(['light', 'dark'])('gives the toast’s button 4.5:1 on the toast in the %s theme', (theme) => {
    const block = new RegExp(`:root\\[data-theme='${theme}'\\] \\{\\n([\\s\\S]*?)\\n\\}`).exec(css)![1]
    const rule = (selector: string) => css.split(`\n${selector} {`)[1].split('}')[0]
    const luminance = (text: string, property: string) => {
      const name = new RegExp(`\\b${property}: var\\((--[\\w-]+)\\)`).exec(text)![1]
      const [r, g, b] = new RegExp(`${name}: #(\\w{6})`).exec(block)![1].match(/../g)!.map((hex) => {
        const c = parseInt(hex, 16) / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [dark, light] = [luminance(rule('.shell-toast > button'), 'color'), luminance(rule('.shell-toast:not(:empty)'), 'background')].sort((a, b) => a - b)
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5)
  })

  it('themes the page without the boot script', () => {
    expect(css).toMatch(/:root,\n:root\[data-theme='light'\] \{/)
  })
})
