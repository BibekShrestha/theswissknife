import { describe, expect, it } from 'vitest'
// @ts-expect-error — plain .mjs helper (Vitest empties CSS imports, so read from disk)
import { readText } from '../../scripts/read-text.mjs'

const paths = Object.keys(import.meta.glob('/src/tools/**/*.css'))

/** Selectors that reach the shell's toolbar: by its own classes, or as any button in the tool's root (`.app`, `.md-app`, …). */
function shellSelectors(css: string): string[] {
  const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(','))
  return selectors
    .map((selector) => selector.trim().replace(/\s+/g, ' '))
    .filter((selector) => /\.shell-/.test(selector) || /^(\.([\w-]+-)?app(?![\w-])\S*[ >]*)?button(?!\.)/.test(selector))
}

describe('tool CSS and the shared toolbar', () => {
  it('recognises a rule that would restyle the shell', () => {
    expect(shellSelectors('.md-app button { gap: 4px }')).toHaveLength(1)
    expect(shellSelectors('@media (x) { .a, .csv-app.dragging > button:hover { gap: 4px } }')).toHaveLength(1)
    expect(shellSelectors('button { gap: 4px }')).toHaveLength(1)
    expect(shellSelectors('.md-app .shell-toolbar button.on { gap: 4px }')).toHaveLength(1)
    expect(shellSelectors('/* .md-app button {} */ .md-row button, button.md-x, .app .badge { gap: 4px }')).toEqual([])
  })

  it('never styles bare buttons at a tool root, nor the shell classes', () => {
    expect(paths.length).toBeGreaterThan(25)
    const found = paths.flatMap((path) => shellSelectors(readText(path.slice(1))).map((selector) => `${path}: ${selector}`))
    expect(found, 'scope these to the tool’s own content (.x-main button)').toEqual([])
  })
})
