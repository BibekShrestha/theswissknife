/**
 * The Period and Window boxes, rendered for real in a DOM.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OtpTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
const type = (input: HTMLInputElement, value: string) => act(() => {
  setText.call(input, value)
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
})
const box = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!
const facts = () => host.querySelector('.otp-facts')?.textContent ?? null
const code = () => host.querySelector('.otp-code')?.textContent ?? null
const settle = () => vi.waitFor(async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
  expect(code()).toMatch(/^\d{3} \d{3}$/)
})

beforeEach(async () => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<OtpTool />))
  type(host.querySelector('#otp-field')!, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  await settle()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('Period', () => {
  it('keeps what is typed and shows no code until it is applied', async () => {
    const period = box('Period')
    act(() => period.focus())
    for (const text of ['', '6', '60']) {
      type(period, text)
      expect(period.value).toBe(text)
      expect(code()).toBeNull()
      expect(facts()).toBeNull()
    }
    expect(host.querySelector('.otp-placeholder')!.textContent).toMatch(/Press Enter in the Period field, or leave it, to see codes for 60 s\./)
    act(() => { period.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await settle()
    expect(facts()).toContain('60 s period')
  })

  it('goes back to the last period when left empty, and clamps on leaving', async () => {
    const period = box('Period')
    act(() => period.focus())
    type(period, '')
    act(() => period.blur())
    expect(period.value).toBe('30')
    expect(facts()).toContain('30 s period')
    act(() => period.focus())
    type(period, '99999')
    act(() => period.blur())
    expect(period.value).toBe('86400')
    await settle()
    expect(facts()).toContain('86400 s period')
  })
})

describe('Check a code', () => {
  const check = () => host.querySelector<HTMLInputElement>('#otp-check-input')

  it('keeps the typed code while the period changes', async () => {
    type(check()!, '123456')
    const period = box('Period')
    act(() => period.focus())
    type(period, '60')
    expect(check()).toBeNull()
    act(() => { period.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await settle()
    expect(facts()).toContain('60 s period')
    expect(check()!.value).toBe('123456')
  })

  it('starts empty for another account, and after Clear everything', async () => {
    const secrets = host.querySelector<HTMLInputElement>('#otp-field')!
    type(secrets, ['alice', 'bob'].map((name) => `otpauth://totp/Example:${name}@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Example`).join(' '))
    await settle()
    const accounts = [...host.querySelectorAll<HTMLButtonElement>('.otp-account')]
    expect(accounts.length).toBe(2)
    type(check()!, '123456')
    act(() => accounts[1].click())
    expect(check()!.value).toBe('')
    act(() => accounts[0].click())
    expect(check()!.value).toBe('')
    const text = secrets.value
    type(check()!, '123456')
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Clear everything"]')!.click())
    type(secrets, text)
    expect(check()!.value).toBe('')
  })
})

describe('Window', () => {
  it('can be emptied and retyped', () => {
    const span = box('Window')
    const rows = () => host.querySelectorAll('.otp-table tbody tr').length
    act(() => span.focus())
    type(span, '')
    expect(span.value).toBe('')
    type(span, '5')
    expect(span.value).toBe('5')
    expect(rows()).toBe(3)
    act(() => span.blur())
    expect(rows()).toBe(11)
  })
})
