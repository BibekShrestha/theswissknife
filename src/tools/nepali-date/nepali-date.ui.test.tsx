// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import NepaliDateTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// the shared toolbar's theme hook reads prefers-color-scheme
window.matchMedia ??= ((media: string) => ({
  matches: false, media, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  clearDrafts()
  vi.useFakeTimers({ toFake: ['Date'] })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

/** `state` is what the browser hands back with an entry on Back. */
function open(hash = '', now = new Date(2026, 11, 26, 12), state: unknown = null) {
  vi.setSystemTime(now)
  window.history.replaceState(state, '', `/nepali-date${hash}`)
  act(() => root.render(<NepaliDateTool />))
}

/** What the browser does when a field's value changes under the user's hands. */
function input(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const blur = (el: HTMLInputElement) => act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })

const field = (label = 'Date') => [...host.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')!.textContent === label)!
const bs = (label?: string) => field(label).querySelector<HTMLInputElement>('input:not([type])')!
const ad = (label?: string) => field(label).querySelector<HTMLInputElement>('input[type="date"]')!
const error = (label?: string) => field(label).querySelector('[role="alert"]')?.textContent ?? ''
const facts = () => host.querySelector('.ndate-facts')!
const copyButtons = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tabpanel"] button[title="Copy"]')]
const allDisabled = () => copyButtons().map((b) => b.disabled)
const notes = () => [...host.querySelectorAll('.ndate-note')].map((n) => n.textContent)
const RANGE = 'Only 1943-04-14 to 2027-04-13 AD (2000–2083 BS) is covered.'

describe('typing an AD date', () => {
  // A date input reports year 0001 after the first year digit, then 0019, 0199.
  it.each([
    ['Date', '#d=2083-09-11'],
    ['From', '#t=math'],
    ['To', '#t=math'],
    ['Start', '#t=math'],
  ])('takes each year digit in %s without an error', (label, hash) => {
    open(hash)
    input(ad(label), '2026-06-24')
    for (const partial of ['0001-06-24', '0019-06-24', '0199-06-24']) {
      input(ad(label), partial)
      expect(ad(label).value).toBe(partial)
      expect(error(label)).toBe('')
      expect(bs(label).value).toBe('2083-03-10')
    }
    input(ad(label), '1995-06-24')
    expect(ad(label).value).toBe('1995-06-24')
    expect(bs(label).value).toBe('2052-03-10')
    expect(error(label)).toBe('')
    expect(allDisabled()).not.toContain(true)
  })

  it('reports a date outside the table once its year is complete, or on leaving the field', () => {
    open('#d=2083-09-11')
    input(ad(), '1942-06-24')
    expect(error()).toBe(RANGE)
    expect(ad().getAttribute('aria-invalid')).toBe('true')

    input(ad(), '0194-06-24')
    expect(error()).toBe('')
    expect(ad().getAttribute('aria-invalid')).toBe('false')
    blur(ad())
    expect(error()).toBe(RANGE)
    expect(ad().value).toBe('0194-06-24')
  })

  it('asks for the rest of an unfinished date on leaving the field', () => {
    open('#d=2083-09-11')
    input(ad(), '')
    expect(error()).toBe('')
    blur(ad())
    expect(error()).toBe('Enter a full, valid AD date.')
    input(ad(), '2026-12-26')
    expect(error()).toBe('')
    expect(allDisabled()).not.toContain(true)
  })
})

describe('results while the date above them is invalid', () => {
  it.each([
    ['BS', () => input(bs(), '5/8/2055')],
    ['AD', () => input(ad(), '1942-06-24')],
    ['a half-typed AD', () => input(ad(), '0019-06-24')],
  ])('are marked and cannot be copied: %s', (_, spoil) => {
    open('#d=2083-09-11')
    expect(allDisabled()).toEqual([false, false, false, false, false])
    expect(facts().className).not.toContain('ndate-old')

    spoil()
    expect(allDisabled()).toEqual([true, true, true, true, true])
    expect(facts().className).toContain('ndate-old')
    expect(notes()).toEqual(['Still showing 11 Poush 2083 (26 December 2026), not the date typed above.'])

    input(bs(), '2083-09-12')
    expect(allDisabled()).not.toContain(true)
    expect(facts().className).not.toContain('ndate-old')
    expect(notes()).toEqual([])
  })

  it('are current again when the same date is picked anew', () => {
    open('#d=2083-09-11')
    input(bs(), '5/8/2055')
    click(host.querySelector('.ndate-day[aria-pressed="true"]')!)
    expect(bs().value).toBe('2083-09-11')
    expect(allDisabled()).not.toContain(true)

    input(bs(), '5/8/2055')
    click([...field().querySelectorAll('button')].find((b) => b.textContent === 'Today')!)
    expect(bs().value).toBe('2083-09-11')
    expect(error()).toBe('')
    expect(allDisabled()).not.toContain(true)

    input(ad(), '0019-06-24')
    input(bs(), '2083-9-11')
    expect(ad().value).toBe('2026-12-26')
    expect(bs().value).toBe('2083-9-11')
    expect(allDisabled()).not.toContain(true)
  })

  it('are marked in Date math only where the invalid date is used', () => {
    open('#t=math&a=2083-01-01&b=2083-09-11&s=2083-09-11&o=add&n=1&u=days')
    // the day count, then the BS and AD result of the period
    expect(allDisabled()).toEqual([false, false, false])
    input(bs('To'), '2083-13-01')
    expect(allDisabled()).toEqual([true, false, false])
    expect(notes()).toEqual(['Still counting 1 Baisakh 2083 to 11 Poush 2083, not the dates typed above.'])
    input(bs('To'), '2083-09-11')
    input(bs('Start'), '2083-13-01')
    expect(allDisabled()).toEqual([false, true, true])
    expect(notes()).toEqual(['Still counting from 11 Poush 2083, not the date typed above.'])
  })
})

describe('today past the end of the table', () => {
  const may2027 = new Date(2027, 4, 5, 12)

  it.each(['', '#d=2083-12-30', '#t=math'])('says so when opened at "%s"', (hash) => {
    open(hash, may2027)
    expect(notes()).toContain('Today, 5 May 2027, is after 13 April 2027 (30 Chaitra 2083), the last day this calendar covers. The tool starts on that day instead of today.')
  })

  it('says nothing up to the last covered day', () => {
    open('', new Date(2027, 3, 13, 12))
    expect(notes()).toEqual([])
    expect(bs().value).toBe('2083-12-30')
  })
})

describe('coming back from another tool', () => {
  const reopen = (hash = '', state: unknown = null) => {
    act(() => root.unmount())
    root = createRoot(host)
    open(hash, undefined, state)
  }
  const tab = (name: string) => click([...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name)!)

  it('keeps both tabs, and a link still wins', () => {
    open()
    input(bs(), '2055-05-08')
    tab('Date math')
    input(bs('Start'), '2060-01-01')
    const { hash } = location
    const { state } = history
    reopen()
    expect(bs('Start').value).toBe('2060-01-01')
    expect(location.hash).toBe(hash)
    // Back brings the fragment along; it names one tab, the draft holds both.
    reopen(hash, state)
    tab('Convert')
    expect(bs().value).toBe('2055-05-08')
    reopen('#d=2082-07-08')
    expect(bs().value).toBe('2082-07-08')
  })

  it('replaces the date with a pasted one, but lets part of a date in', () => {
    open()
    const paste = (text: string) => {
      bs().setSelectionRange(0, 0)
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
      act(() => { bs().dispatchEvent(event) })
      return bs().selectionEnd
    }
    expect(paste('2055-05-08')).toBe(bs().value.length)
    expect(paste('05')).toBe(0)
  })
})
