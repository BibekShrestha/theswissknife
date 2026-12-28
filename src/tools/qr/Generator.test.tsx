/**
 * The generator's number boxes, and what it keeps, rendered for real in a DOM.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import Generator from './Generator'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const mount = () => act(() => root.render(<Generator showToast={() => undefined} dismissToast={() => undefined} />))

beforeEach(() => {
  clearDrafts()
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

describe('the content', () => {
  const text = () => host.querySelector<HTMLTextAreaElement>('.qr-text')!
  const tab = (name: string) => act(() => [...host.querySelectorAll<HTMLButtonElement>('.qr-presets button, .qr-mode button')].find((b) => b.textContent!.endsWith(name))!.click())
  const labelled = (name: string) => [...host.querySelectorAll('.qr-field')].find((f) => f.textContent!.startsWith(name))!.querySelector('input')!
  const write = (value: string, box = text()) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, value)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const reopen = () => {
    act(() => root.unmount())
    root = createRoot(host)
    mount()
  }
  const paste = () => {
    text().setSelectionRange(0, 0)
    act(() => { text().dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })) })
    return text().selectionEnd
  }

  it('lets a paste replace the untouched sample, not text of your own', () => {
    mount()
    expect(paste()).toBe(text().value.length)
    write('https://example.com/menu')
    expect(paste()).toBe(0)
    tab('Batch')
    expect(paste()).toBe(text().value.length)
  })

  it('survives a visit to another tool, without the Wi-Fi password', () => {
    mount()
    write('https://example.com/menu')
    tab('Wi-Fi')
    type(labelled('Network name'), 'Home')
    type(labelled('Password'), 'hunter22')
    reopen()
    expect(labelled('Network name').value).toBe('Home')
    expect(labelled('Password').value).toBe('')
    tab('Text / URL')
    expect(text().value).toBe('https://example.com/menu')
    write('WIFI:T:WPA;S:Home;P:hunter22;;')
    tab('Batch')
    write('door\tWIFI:T:WPA;S:Home;P:hunter22;;')
    reopen()
    expect(host.innerHTML).not.toContain('hunter22')
    tab('Single')
    expect(text().value).toBe('https://theswissknife.com')
  })

  it.each([
    'otpauth://totp/Test:a?secret=JBSWY3DP&issuer=Test',
    '  OTPAUTH://TOTP/Test:a?secret=JBSWY3DP ',
    'my code: otpauth://hotp/Test?secret=JBSWY3DP&counter=1 (keep)',
    'otpauth-migration://offline?data=JBSWY3DP',
    'Otpauth-Migration://offline?data=JBSWY3DP',
    'https://example.com/qr?text=otpauth%3A%2F%2Ftotp%2FTest%3Fsecret%3DJBSWY3DP',
    'wifi:s:Home;t:WPA;p:JBSWY3DP;;',
    '-----BEGIN PRIVATE KEY-----\nJBSWY3DP\n-----END PRIVATE KEY-----',
    '[Interface]\nPrivateKey = JBSWY3DP=\nAddress = 10.0.0.2/32',
    'https://me:JBSWY3DP@example.com/',
    'https://example.com/login?access_token=JBSWY3DP',
    'https://example.com/login?accessToken=JBSWY3DP',
    'https://example.com/x?api_key=JBSWY3DP',
    'https://example.com/x?pwd=JBSWY3DP',
    'Bearer JBSWY3DP0000',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.JBSWY3DP',
  ])('keeps no secret for the next visit: %s', (secret) => {
    const load = { preset: 'text' as const, fields: { text: secret }, exact: true }
    act(() => root.render(<Generator showToast={() => undefined} dismissToast={() => undefined} load={load} />)) // scanned
    expect(text().value).toBe(secret)
    reopen()
    expect(text().value).toBe('https://theswissknife.com')
    write(secret)
    tab('SMS')
    const message = () => host.querySelector<HTMLTextAreaElement>('.qr-form textarea')!
    write(secret, message())
    reopen()
    expect(message().value).toBe('')
    tab('Text / URL')
    expect(text().value).toBe('https://theswissknife.com')
    tab('Batch')
    write(`a\thttps://example.com\nb\t${secret}`)
    reopen()
    expect(text().value).toContain('https://theswissknife.com/qr')
    expect(host.innerHTML).not.toContain('JBSWY3DP')
    expect(JSON.stringify(localStorage)).not.toContain('JBSWY3DP')
  })

  it.each(['https://example.com/menu?ref=table#top', 'Ask for the key at the desk: WIFI: free', 'me@example.com', 'https://medium.com/@me'])('keeps %s', (value) => {
    mount()
    write(value)
    reopen()
    expect(text().value).toBe(value)
  })

  it('can undo a scanned code loaded over what was typed', () => {
    const showToast = vi.fn()
    const dismissToast = vi.fn()
    const load = { preset: 'text' as const, fields: { text: 'scanned' }, ecc: 'H' as const, exact: true }
    act(() => root.render(<Generator showToast={showToast} dismissToast={dismissToast} />))
    write('mine')
    act(() => root.render(<Generator showToast={showToast} dismissToast={dismissToast} load={load} />))
    expect(text().value).toBe('scanned')
    act(() => showToast.mock.calls[0][1].run())
    expect(text().value).toBe('mine')
    expect(stored().encode.ecc).toBe('M')
    dismissToast.mockClear()
    write('newer')
    expect(dismissToast).toHaveBeenCalled()
  })
})
