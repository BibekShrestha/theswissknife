/**
 * The generator's number boxes, rendered for real in a DOM.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Generator from './Generator'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const mount = () => act(() => root.render(<Generator showToast={() => undefined} />))

beforeEach(() => {
  localStorage.clear()
  // jsdom has no canvas; the preview is not what these tests are about.
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => undefined, set: () => true })) as never
  ;(globalThis as { Path2D?: unknown }).Path2D ??= class {}
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const px = () => host.querySelector<HTMLInputElement>('input[aria-label="Exact size in pixels"]')
const size = () => [...host.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'custom'))!
const stored = () => JSON.parse(localStorage.getItem('qr.settings.v1')!)
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
})
const pick = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(size(), value)
  size().dispatchEvent(new Event('change', { bubbles: true }))
})

describe('the export size', () => {
  it('shows the px box only for Custom…, and puts the cursor in it', () => {
    mount()
    expect(px()).toBeNull()
    pick('custom')
    expect(size().value).toBe('custom')
    expect(document.activeElement).toBe(px())
    pick('512')
    expect(px()).toBeNull()
    expect(stored().px).toBe(512)
  })

  it('keeps what is typed and applies 64–8192 on leaving', () => {
    mount()
    pick('custom')
    for (const text of ['6', '60', '600']) {
      type(px()!, text)
      expect(px()!.value).toBe(text)
      expect(stored().px).toBe(1024)
    }
    act(() => px()!.blur())
    expect(stored().px).toBe(600)
    act(() => px()!.focus())
    type(px()!, '9')
    act(() => { px()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(px()!.value).toBe('64')
    expect(stored().px).toBe(64)
  })

  // Applying the size moves nothing above Download, or a click there would miss it.
  it('warns about the size being typed, before it is applied', () => {
    const warnings = () => host.querySelector('.qr-warnings')?.textContent ?? ''
    mount()
    pick('custom')
    type(px()!, '80')
    expect(warnings()).toContain('px per module at 80px')
    expect(stored().px).toBe(1024)
    const typed = warnings()
    act(() => px()!.blur())
    expect(warnings()).toBe(typed)
    expect(stored().px).toBe(80)

    act(() => px()!.focus())
    type(px()!, '')
    expect(warnings()).toBe(typed)
    type(px()!, '1024')
    expect(warnings()).toBe('')
    expect(stored().px).toBe(80)
    act(() => { px()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(warnings()).toBe('')
    expect(stored().px).toBe(1024)

    // Below the limit the warning names the size that will be applied.
    type(px()!, '9')
    expect(warnings()).toContain('at 64px')
    pick('512')
    expect(warnings()).toBe('')
    expect(stored().px).toBe(512)
  })

  it('opens on a remembered custom size without taking focus', () => {
    localStorage.setItem('qr.settings.v1', JSON.stringify({ px: 777 }))
    mount()
    expect(size().value).toBe('custom')
    expect(px()!.value).toBe('777')
    expect(document.activeElement).not.toBe(px())
  })
})

describe('the minimum version', () => {
  it('can be emptied and retyped', () => {
    mount()
    const box = [...host.querySelectorAll<HTMLInputElement>('.qr-narrow input')].find((i) => i.max === '40')!
    act(() => box.focus())
    type(box, '')
    expect(box.value).toBe('')
    type(box, '12')
    expect(stored().encode.minVersion).toBe(1)
    act(() => box.blur())
    expect(stored().encode.minVersion).toBe(12)
  })
})
