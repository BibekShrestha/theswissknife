// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import DatesTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
window.matchMedia ??= ((media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} })) as never

let host: HTMLDivElement
let root: Root

/** `state` is what the browser hands back with an entry on Back. */
function open(hash = '', state: unknown = null) {
  history.replaceState(state, '', `/dates${hash}`)
  root = createRoot(host)
  act(() => root.render(<DatesTool />))
}
const reopen = (hash = '', state: unknown = null) => {
  act(() => root.unmount())
  open(hash, state)
}
const zones = () => [...host.querySelectorAll('.dates-conv-id')].map((z) => z.textContent!.split(' ')[0])
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)
const press = (name: string) => act(() => button(name)!.click())
const iso = () => host.querySelector<HTMLInputElement>('.dates-iso')!
const type = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(iso(), value)
  iso().dispatchEvent(new Event('input', { bubbles: true }))
})

beforeEach(() => {
  clearDrafts()
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  history.replaceState(null, '', '/')
})

it('brings zones, time and the open tab back at a bare address', () => {
  const hash = '#zones=Asia/Kathmandu,UTC&at=2026-03-29T08:15Z'
  open(hash)
  reopen()
  expect(zones()).toEqual(['Asia/Kathmandu', 'UTC'])
  expect(location.hash).toBe(hash)
  press('Durations')
  type('P3W')
  reopen()
  expect(iso().value).toBe('P3W')
  expect(location.hash).toContain('P3W')
  press('Convert')
  expect(location.hash).toBe(hash)
})

it('lets a link win, and leaves what it does not mention', () => {
  open('#zones=Asia/Kathmandu,UTC&at=2026-03-29T08:15Z')
  press('Durations')
  type('P3W')
  reopen('#zones=Europe/London')
  expect(zones()).toEqual(['Europe/London'])
  expect(host.textContent).toContain('following the clock')
  press('Durations')
  expect(iso().value).toBe('P3W')
})

it('keeps newer edits when Back returns to an older entry', () => {
  open('#zones=Asia/Kathmandu,UTC&at=2026-03-29T08:15Z')
  const { hash } = location
  const { state } = history
  reopen()
  press('One hour later')
  press('Durations')
  type('P3W')
  reopen(hash, state)
  expect(iso().value).toBe('P3W')
  press('Convert')
  expect(location.hash).toBe('#zones=Asia/Kathmandu,UTC&at=2026-03-29T09:15Z')
  reopen(hash) // the same link opened anew
  expect(location.hash).toBe(hash)
})

it('can undo an example picked over a duration of your own', () => {
  open()
  press('Durations')
  press('P1W')
  expect(button('Undo')).toBeUndefined()
  type('P3W')
  press('PT90M')
  expect(iso().value).toBe('PT90M')
  press('Undo')
  expect(iso().value).toBe('P3W')
  press('PT90M')
  type('P4W')
  expect(button('Undo')).toBeUndefined()
})
