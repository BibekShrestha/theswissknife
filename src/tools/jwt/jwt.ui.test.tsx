// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { generateKeyMaterial, signJws } from './crypto'
import DecodeView from './DecodeView'
import GenerateView from './GenerateView'
import { b64urlDecodeString } from './jwt'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

async function render(node: React.ReactNode): Promise<HTMLDivElement> {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(node))
  return host
}

/**
 * Let time pass in short act() slices. act() defers React's renders and
 * effects to the end of its scope, so one long act would hide any effect
 * that a state update triggers (e.g. the private key → derive public key
 * chain) until after the wait; whether that second async stage then landed
 * in time depended on how the Node version schedules WebCrypto callbacks.
 */
async function settle(ms = 450) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)) })
  }
}

/** Wait (in act slices) until `ready()` holds, failing after `ms`. */
async function waitFor(ready: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; !ready(); ) {
    if (Date.now() > end) throw new Error('timed out waiting for the UI')
    await act(async () => { await new Promise((r) => setTimeout(r, 10)) })
  }
}

async function type(el: HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

const byLabel = <T extends HTMLElement>(root: HTMLElement, label: string) => {
  const el = root.querySelector<T>(`[aria-label="${label}"]`)
  if (!el) throw new Error(`no element labelled ${label}`)
  return el
}

const SECRET = 'your-256-bit-secret'
const decode = () => render(<DecodeView onCopy={() => {}} showToast={() => {}} dismissToast={() => {}} />)

describe('DecodeView verification uses the token alg (JWT-1)', () => {
  it('never reports alg:none as verified, even with a matching HS256 signature', async () => {
    const el = await decode()
    await type(byLabel(el, 'Encoded token'), 'eyJhbGciOiJub25lIn0.eyJhZG1pbiI6dHJ1ZX0.yZgFNICOJlYH48MJPy8Po--HKI82wVCNUw8ePHb3dgw')
    await settle()
    const badge = el.querySelector('.sig-badge')!.textContent!
    expect(badge).not.toContain('signature verified')
    expect(badge).toContain('none')
  })

  it.each(['hs256', 'ES256K'])('does not verify a token claiming alg %s', async (alg) => {
    const token = await signJws('HS256', JSON.stringify({ alg }), '{"admin":true}', { text: SECRET, secretIsB64: false })
    const el = await decode()
    await type(byLabel(el, 'Encoded token'), token)
    await settle()
    const badge = el.querySelector('.sig-badge')!.textContent!
    expect(badge).not.toContain('signature verified')
    expect(badge).toContain(alg)
  })

  it('still verifies a well-formed HS256 token', async () => {
    const el = await decode()
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('signature verified')
  })
})

describe('DecodeView keeps decoded values faithful (JWT-4)', () => {
  it('shows and re-signs large integers exactly, and warns on duplicate keys', async () => {
    const token = await signJws('HS256', '{"alg":"HS256"}', '{"id":12345678901234567890,"admin":false,"admin":true}', { text: SECRET, secretIsB64: false })
    const el = await decode()
    await type(byLabel(el, 'Encoded token'), token)
    const payload = byLabel<HTMLTextAreaElement>(el, 'Payload JSON')
    expect(payload.value).toContain('12345678901234567890')
    expect(el.textContent).toContain('Duplicate key "admin"')
    await type(payload, payload.value.replace('"id"', '"x": 1,\n  "id"'))
    await settle(100)
    const next = byLabel<HTMLTextAreaElement>(el, 'Encoded token').value
    expect(next).not.toBe(token)
    expect(b64urlDecodeString(next.split('.')[1])).toBe('{"x":1,"id":12345678901234567890,"admin":false,"admin":true}')
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('signature verified')
  })
})

describe('DecodeView key presence (JWT-10)', () => {
  it('verifies with a whitespace-only secret, as it signs with one', async () => {
    const token = await signJws('HS256', '{"alg":"HS256"}', '{}', { text: '   ', secretIsB64: false })
    const el = await decode()
    await type(byLabel(el, 'Encoded token'), token)
    await type(byLabel(el, 'HMAC secret'), '   ')
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('signature verified')
  })
})

describe('DecodeView sample and Clear', () => {
  it('does not call a token invalid because the sample secret is still there', async () => {
    const token = await signJws('HS256', '{"alg":"HS256"}', '{}', { text: 'mine', secretIsB64: false })
    const el = await decode()
    await type(byLabel(el, 'Encoded token'), token)
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toBe('enter the secret to verify')
    await type(byLabel(el, 'HMAC secret'), 'wrong')
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('invalid signature')
    await type(byLabel(el, 'HMAC secret'), 'mine')
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('signature verified')
  })

  it('asks for the sample secret when Sample meets another one', async () => {
    const el = await decode()
    await type(byLabel(el, 'HMAC secret'), 'mine')
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toBe('enter the secret to verify')
    await type(byLabel(el, 'HMAC secret'), SECRET)
    await settle()
    expect(el.querySelector('.sig-badge')!.textContent).toContain('signature verified')
  })

  it('clears the decoded parts with the token, and Undo restores them with the alg', async () => {
    let undo = () => {}
    const el = await render(<DecodeView onCopy={() => {}} showToast={(_, action) => { undo = action!.run }} dismissToast={() => {}} />)
    const token = await signJws('HS512', '{"alg":"HS512"}', '{"a":1}', { text: SECRET, secretIsB64: false })
    await type(byLabel(el, 'Encoded token'), token)
    await act(async () => byLabel(el, 'Clear').click())
    expect(byLabel<HTMLTextAreaElement>(el, 'Payload JSON').value).toBe('')
    await act(async () => undo())
    expect(byLabel<HTMLTextAreaElement>(el, 'Encoded token').value).toBe(token)
    expect(byLabel<HTMLTextAreaElement>(el, 'Payload JSON').value).toBe('{\n  "a": 1\n}')
    expect(byLabel<HTMLSelectElement>(el, 'Signing algorithm').value).toBe('HS512')
  })
})

describe('GenerateView public key (JWT-5)', () => {
  it('re-derives the shown public key when the private key or alg changes', async () => {
    const el = await render(<GenerateView onCopy={() => {}} />)
    await type(byLabel(el, 'Signing algorithm'), 'ES256')
    const pub = () => el.querySelector<HTMLTextAreaElement>('[aria-label="Generated public key"]')
    await act(async () => el.querySelector<HTMLButtonElement>('.jwt-card-actions button')!.click())
    await waitFor(() => Boolean(pub()))
    const first = pub()!.value
    expect(first).toContain('BEGIN PUBLIC KEY')

    const other = await generateKeyMaterial('ES256')
    if (other.kind !== 'pair') throw new Error('expected pair')
    await type(byLabel(el, 'Private key to sign with'), other.privatePem)
    await waitFor(() => pub()?.value === other.publicPem)
    expect(pub()!.value).not.toBe(first)

    await type(byLabel(el, 'Signing algorithm'), 'ES384')
    await settle(300) // a P-256 key cannot be used for ES384: nothing may appear
    expect(pub()).toBeNull()
  })
})

describe('GenerateView header alg follows the signing alg (JWT-6)', () => {
  it('switches the dropdown to a supported header alg and refuses an unsupported one', async () => {
    const el = await render(<GenerateView onCopy={() => {}} />)
    await type(byLabel(el, 'HMAC secret'), 'k')
    await type(byLabel(el, 'Header JSON'), '{"alg":"HS512","typ":"JWT"}')
    await settle()
    expect(byLabel<HTMLSelectElement>(el, 'Signing algorithm').value).toBe('HS512')
    const token = el.querySelector('.jwt-token-out')!.textContent!.trim()
    expect(JSON.parse(b64urlDecodeString(token.split('.')[0])).alg).toBe('HS512')
    expect(token.split('.')[2].length).toBe(86) // a 64-byte HS512 MAC

    await type(byLabel(el, 'Header JSON'), '{"alg":"none"}')
    await settle()
    expect(el.querySelector('.jwt-token-out')).toBeNull()
    expect(el.querySelector('.jwt-error')!.textContent).toContain('"none"')
  })
})

describe('JWT page landmarks', () => {
  it('renders exactly one <main id="main-content"> around both views', async () => {
    // the shared toolbar's theme hook reads prefers-color-scheme
    window.matchMedia ??= ((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    const { default: JwtTool } = await import('./index')
    const el = await render(<JwtTool />)
    expect(el.querySelectorAll('main').length).toBe(1)
    expect(el.querySelectorAll('#main-content').length).toBe(1)
    expect(el.querySelector('main')!.querySelectorAll('.jwt-panes').length).toBe(2)
  })
})

describe('JWT form accessibility (JWT-7)', () => {
  function audit(el: HTMLElement) {
    expect(el.querySelectorAll('label label').length).toBe(0)
    for (const field of el.querySelectorAll('input, textarea, select')) {
      const named = field.getAttribute('aria-label') || field.closest('label') || (field.id && el.querySelector(`label[for="${field.id}"]`))
      expect(named, field.outerHTML).toBeTruthy()
    }
  }

  it('labels every field in both views, HMAC and asymmetric', async () => {
    const d = await decode()
    audit(d)
    await type(byLabel(d, 'Signing algorithm'), 'RS256')
    audit(d)
    act(() => root?.unmount())
    host?.remove()
    root = null
    const g = await render(<GenerateView onCopy={() => {}} />)
    audit(g)
    await type(byLabel(g, 'Signing algorithm'), 'RS256')
    audit(g)
  })
})
