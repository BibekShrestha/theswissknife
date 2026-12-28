/**
 * The lab's starting flags and the way out of a pattern u or v refuses,
 * rendered for real with the worker answering in place.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import { evaluateJavascript } from './javascript'
import type { LabState } from './share'

const link = vi.hoisted(() => ({ state: null as unknown }))
vi.mock('./share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./share')>()),
  decodeFragment: async () => link.state as LabState | null,
}))
vi.mock('./editor/SubjectEditor', () => ({ default: () => null }))
vi.mock('./runner', () => ({
  createRegexRunner: () => ({ run: async (request: Parameters<typeof evaluateJavascript>[0]) => evaluateJavascript(request), dispose() {} }),
  createTestsRunner: () => ({ run: async () => ({ results: [], elapsedMs: 0, error: null }), dispose() {} }),
}))

const { default: RegexTool } = await import('./index')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const mount = async () => {
  await act(async () => root.render(<RegexTool />))
  await settle()
}
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)) })
const pattern = () => host.querySelector<HTMLInputElement>('input[aria-label="Regex pattern"]')!
const flags = () => [...host.querySelectorAll('.regex-flag-btn[aria-pressed="true"]')].map((b) => b.textContent).join('')
const alert = () => host.querySelector('.regex-error')?.textContent ?? null
const type = async (value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(pattern(), value)
    pattern().dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

beforeEach(() => {
  clearDrafts()
  link.state = null
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('regex flags', () => {
  it('starts with g alone, so everyday escapes work, and the sample still matches', async () => {
    await mount()
    expect(flags()).toBe('g')
    expect(host.querySelectorAll('.regex-match').length).toBe(4)
    await type('foo\\-bar')
    expect(alert()).toBeNull()
  })

  it('keeps the flags a link carries, and offers to turn off the one in the way', async () => {
    link.state = { pattern: 'foo\\-bar', flags: 'gu', operation: 'match', replacement: '', subject: 'foo-bar' }
    await mount()
    expect(flags()).toBe('gu')
    expect(alert()).toContain('Valid without the u flag.')
    const off = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Turn off u')!
    act(() => off.click())
    expect(document.activeElement).toBe(pattern())
    await settle()
    expect(flags()).toBe('g')
    expect(alert()).toBeNull()
    expect(host.querySelectorAll('.regex-match').length).toBe(1)
  })
})
