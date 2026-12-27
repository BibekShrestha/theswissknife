// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import HashTool from './index'
import { digest, toHex, utf8 } from './hash'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// the shared toolbar's theme hook reads prefers-color-scheme
window.matchMedia ??= ((media: string) => ({
  matches: false, media, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeEach(clearDrafts)

afterEach(() => {
  vi.restoreAllMocks()
  act(() => root?.unmount())
  host?.remove()
})

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)) })

describe('HASH-1: digests never outlive their input', () => {
  it('hides old rows and the old match while new input hashes, and after an error', async () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => root!.render(<HashTool />))
    await settle()
    const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="Text to hash"]')!
    await type(textarea, 'abc')
    await settle()
    const sha = toHex(await digest('SHA-256', utf8('abc')))
    expect(host.textContent).toContain(sha)
    await type(host.querySelector<HTMLInputElement>('[aria-label="Expected checksum"]')!, sha)
    expect(host.querySelector('.hash-compare')!.textContent).toContain('Matches SHA-256')

    // the next input never finishes hashing
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(() => new Promise(() => {}))
    await type(textarea, 'abcd')
    await settle()
    expect(host.textContent).not.toContain(sha)
    expect(host.querySelector('.hash-compare')!.textContent).not.toContain('Matches')
    expect(host.querySelector('.hash-results')!.textContent).toContain('Computing')

    // the next one fails
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('boom'))
    await type(textarea, 'abc')
    await settle()
    expect(host.querySelector('.hash-results [role="alert"]')!.textContent).toContain('boom')
    expect(host.textContent).not.toContain(sha)
    expect(host.querySelector('.hash-compare')!.textContent).not.toContain('Matches')
  })
})

describe('a checksum this tool cannot compare', () => {
  it('names MD5 as a warning, and keeps red for a real mismatch', async () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => root!.render(<HashTool />))
    await settle()
    const field = host.querySelector<HTMLInputElement>('[aria-label="Expected checksum"]')!
    const note = host.querySelector('.hash-compare')!
    await type(field, '5eb63bbbe01eeed093cb22bb8f5acdc3')
    expect(note.textContent).toBe('32 hex digits is the usual length of MD5, which this tool does not compute, so it cannot be compared here.')
    expect(note.className).toContain('is-unsupported')
    await type(field, 'ab'.repeat(32))
    expect(note.textContent).toBe('No match against any digest below.')
    expect(note.className).toContain('is-none')
  })
})

describe('what survives', () => {
  const open = async () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => root!.render(<HashTool />))
    await settle()
  }
  const field = (label: string) => host!.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
  const click = (name: string) => act(async () => {
    [...host!.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!.click()
  })
  const pick = async (name: string, text: string) => {
    const input = host!.querySelector<HTMLInputElement>('input[type=file]')!
    const bytes = utf8(text)
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name, size: bytes.length, arrayBuffer: async () => bytes.buffer }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await settle()
  }

  it('keeps the checksum and settings over a visit elsewhere, never the HMAC key', async () => {
    await open()
    await type(field('HMAC key'), 'top secret')
    await type(field('Expected checksum'), 'abcd')
    await click('Base64')
    act(() => root!.unmount())
    host!.remove()
    await open()
    expect(field('HMAC key').value).toBe('')
    expect(field('Expected checksum').value).toBe('abcd')
    expect(host!.innerHTML).not.toContain('top secret')
  })

  it('brings back both the file and the text under it after Clear', async () => {
    await open()
    await type(field('Text to hash'), 'mine')
    await pick('a.bin', 'abc')
    expect(host!.querySelector('.hash-file')!.textContent).toContain('a.bin')
    await click('Clear')
    expect(field('Text to hash').value).toBe('')
    await click('Undo')
    expect(host!.querySelector('.hash-file')!.textContent).toContain('a.bin')
    await click('Back to text')
    expect(field('Text to hash').value).toBe('mine')
  })

  it('drops the Undo when a file is opened', async () => {
    await open()
    await type(field('Text to hash'), 'mine')
    await click('Clear')
    await pick('a.bin', 'abc')
    expect(host!.querySelector('.shell-toast')!.textContent).toBe('')
  })
})
