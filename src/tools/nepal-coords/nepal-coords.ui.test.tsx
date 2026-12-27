// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import NepalCoordsTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  clearDrafts()
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  history.replaceState(null, '', '/nepal-coords')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<NepalCoordsTool />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function paste(text: string) {
  const area = host.querySelector<HTMLTextAreaElement>('.ncoord-textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const summary = () => host.querySelector('.ncoord-batch-summary > span')!.textContent
const mismatch = () => host.querySelector('.ncoord-mismatch')
const pressed = () => host.querySelector('[aria-label="Batch input is"] [aria-pressed="true"]')!

it('offers to switch when latitude/longitude is pasted into a MUTM list', () => {
  paste('KTM,27.7056,85.3147')
  expect(mismatch()!.textContent).toContain('These look like latitude/longitude')
  expect(pressed().textContent).toBe('MUTM E/N') // never switched silently
  expect(summary()).toBe('0 converted, 1 outside Nepal')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(mismatch()).toBeNull()
  expect(pressed().textContent).toBe('Lat/lon')
  expect(document.activeElement).toBe(pressed())
  expect(summary()).toBe('1 converted')
  expect(host.querySelector('.ncoord-table')!.textContent).toContain('27.70560000')
})

it('offers the reverse, and counts bad and outside lines apart', () => {
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Lat/lon')!.click())
  paste('630391.974,3066418.735')
  expect(mismatch()!.textContent).toContain('These look like MUTM')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(summary()).toBe('1 converted')
  paste('A,630391.974,3066418.735\nB,630391,1000000\nC,x,3066418')
  expect(mismatch()).toBeNull()
  expect(summary()).toBe('1 converted, 1 outside Nepal, 1 not converted')
})

const zoneButton = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Batch zone"] button')].find((b) => b.textContent === label)!

it('switches to each point’s own zone, unless one was picked', () => {
  paste('BIR,26.4525,87.2718')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(zoneButton('Nearest each').getAttribute('aria-pressed')).toBe('true')
  expect(summary()).toBe('1 converted')
  act(() => zoneButton('84° E').click())
  expect(summary()).toBe('1 converted (1 far from the chosen zone)')
  const kind = (label: string) => act(() => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Batch input is"] button')].find((b) => b.textContent === label)!.click())
  kind('MUTM E/N')
  kind('Lat/lon')
  expect(zoneButton('84° E').getAttribute('aria-pressed')).toBe('true')
})

const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)
const press = (name: string) => act(() => button(name)!.click())
const boxes = () => [...host.querySelectorAll<HTMLInputElement>('.ncoord-fields input')]
const values = () => boxes().map((b) => b.value)
function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function pasteInto(el: HTMLInputElement, text: string) {
  el.setSelectionRange(0, 0)
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
  act(() => { el.dispatchEvent(event) })
}

it('starts empty, and Sample and Clear can be undone until the next edit', () => {
  expect(values()).toEqual(['', ''])
  expect(host.textContent).toContain('Enter a latitude and a longitude.')
  press('Sample')
  expect(values()).toEqual(['27.7056', '85.3147'])
  press('Clear point')
  expect(button('Undo')).toBeUndefined() // only the sample went

  type(boxes()[0], '28.2')
  type(boxes()[1], '83.98')
  press('Sample')
  press('Undo')
  expect(values()).toEqual(['28.2', '83.98'])
  press('Clear point')
  type(boxes()[0], '26')
  expect(button('Undo')).toBeUndefined()
  expect(values()).toEqual(['26', ''])
})

it('lets a pasted number replace the sample’s, not one of your own', () => {
  press('Sample')
  pasteInto(boxes()[0], '28.2')
  expect([boxes()[0].selectionStart, boxes()[0].selectionEnd]).toEqual([0, 7])
  type(boxes()[0], '28.2')
  // not beside the sample's longitude, which would be a point nobody meant
  expect(values()).toEqual(['28.2', ''])
  type(boxes()[1], '83.98')
  pasteInto(boxes()[0], '1')
  expect(boxes()[0].selectionEnd).toBe(0)
  expect(values()).toEqual(['28.2', '83.98'])

  press('Sample')
  press('84° E') // a zone picked, still the sample's numbers
  pasteInto(boxes()[1], '83.98')
  expect(values()).toEqual(['', '85.3147'])
  press('Sample')
  pasteInto(boxes()[1], '28.2, 83.98')
  expect(values()).toEqual(['28.20000000', '83.98000000'])
})

it('puts the cursor in the emptied field after Clear', () => {
  type(boxes()[0], '28.2')
  press('Clear point')
  expect(document.activeElement).toBe(boxes()[0])
  paste('BIR,26.4525,87.2718')
  press('Clear list')
  expect(document.activeElement).toBe(host.querySelector('.ncoord-textarea'))
})

it('keeps the point on Back, also one the address cannot carry', () => {
  type(boxes()[0], '27.7x')
  type(boxes()[1], '85.3')
  act(() => root.unmount())
  root = createRoot(host)
  act(() => root.render(<NepalCoordsTool />)) // the same history entry, as after Back
  expect(values()).toEqual(['27.7x', '85.3'])
})

it('brings the point and the list back after another tool, unless a link says otherwise', () => {
  type(boxes()[0], '28.2')
  type(boxes()[1], '83.98')
  paste('BIR,26.4525,87.2718')
  act(() => mismatch()!.querySelector('button')!.click())
  const reopen = (hash: string) => {
    act(() => root.unmount())
    history.replaceState(null, '', `/nepal-coords${hash}`)
    root = createRoot(host)
    act(() => root.render(<NepalCoordsTool />))
  }
  reopen('')
  expect(values()).toEqual(['28.2', '83.98'])
  expect(location.hash).toBe('#i=geo&z=auto&lat=28.2&lon=83.98&s=epsg6208')
  expect(summary()).toBe('1 converted')
  press('Clear list')
  expect(host.querySelector('.ncoord-batch-summary')).toBeNull()
  press('Undo')
  expect(summary()).toBe('1 converted')
  reopen('#i=geo&z=auto&lat=27&lon=85&s=epsg6208')
  expect(values()).toEqual(['27', '85'])
})
